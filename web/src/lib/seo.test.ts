import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'

import type { FestivalEvent } from './festivalEvent'
// Каждый тест берёт модуль заново: festivalJsonLd читает FEST_CANCELLED на уровне
// модуля, поэтому подменять флаг можно только до импорта. Дата праздника
// подменяется там же — из неё считается конец праздника.
async function loadSeo(cancelled: boolean, festDateIso?: string) {
  vi.resetModules()
  vi.doMock('./site', async () => {
    const actual = await vi.importActual<typeof import('./site')>('./site')
    return {
      ...actual,
      FEST_CANCELLED: cancelled,
      ...(festDateIso ? { FEST_DATE_ISO: festDateIso } : {}),
    }
  })
  return import('./seo')
}

const EVENTS: FestivalEvent[] = [
  { title: 'Город мастеров', startDate: '2026-07-25T09:00:00+03:00', endDate: '2026-07-25T15:00:00+03:00', venue: 'Городской парк' },
  { title: 'Карнавальное шествие', startDate: '2026-07-25T11:00:00+03:00', summary: 'От РЦКД к стадиону' },
]

const CANCELLED = 'https://schema.org/EventCancelled'
const SCHEDULED = 'https://schema.org/EventScheduled'

beforeEach(() => vi.resetModules())
afterEach(() => vi.doUnmock('./site'))

describe('festivalJsonLd — сцепка статуса праздника', () => {
  // Баг сессии 8: праздник был помечен отменённым, а события афиши остались
  // EventScheduled — поисковики видели «отменён» и «состоится» одновременно.
  it.each([true, false])('статус subEvent совпадает со статусом праздника (отменён: %s)', async (cancelled) => {
    const { festivalJsonLd } = await loadSeo(cancelled)
    const ld = festivalJsonLd(EVENTS) as { eventStatus: string; subEvent: { eventStatus: string }[] }

    expect(ld.eventStatus).toBe(cancelled ? CANCELLED : SCHEDULED)
    expect(ld.subEvent).toHaveLength(EVENTS.length)
    for (const sub of ld.subEvent) expect(sub.eventStatus).toBe(ld.eventStatus)
  })

  // Бесплатный вход на несостоявшийся праздник — противоречие, за которое
  // Google снимает разметку целиком.
  it.each([true, false])('offers есть тогда и только тогда, когда праздник в силе (отменён: %s)', async (cancelled) => {
    const { festivalJsonLd } = await loadSeo(cancelled)
    const ld = festivalJsonLd() as { eventStatus: string; offers?: unknown }

    expect('offers' in ld).toBe(ld.eventStatus === SCHEDULED)
  })

  it('бесплатный вход на несостоявшемся празднике — тоже не обещаем', async () => {
    // `isAccessibleForFree` — то же утверждение о цене, что и `offers` с ценой
    // 0. Правило «на отменённом празднике обещаний о цене нет» должно действовать
    // на оба поля: раньше оно действовало только на `offers`.
    const { festivalJsonLd } = await loadSeo(true)
    const ld = festivalJsonLd() as { eventStatus: string; offers?: unknown; isAccessibleForFree?: unknown }

    expect('offers' in ld).toBe(false)
    expect('isAccessibleForFree' in ld).toBe(false)
  })

  it('при празднике в силе обещание бесплатного входа на месте', async () => {
    const { festivalJsonLd } = await loadSeo(false)
    const ld = festivalJsonLd() as { isAccessibleForFree?: unknown }

    expect(ld.isAccessibleForFree).toBe(true)
  })

  it('при отмене описание начинается с сообщения об отмене', async () => {
    const { festivalJsonLd } = await loadSeo(true)
    const ld = festivalJsonLd() as { description: string }

    expect(ld.description).toMatch(/^Ярмарка Казанская.*не состоится\./)
  })
})

describe('festivalJsonLd — структура', () => {
  it('без событий ключа subEvent нет вовсе (пустой массив ломает валидатор)', async () => {
    const { festivalJsonLd } = await loadSeo(true)
    expect('subEvent' in festivalJsonLd()).toBe(false)
  })

  it('даты праздника и событий — ISO со смещением МСК', async () => {
    const { festivalJsonLd } = await loadSeo(true)
    const ld = festivalJsonLd(EVENTS) as {
      startDate: string
      endDate: string
      subEvent: { startDate: string; endDate?: string }[]
    }

    const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+03:00$/
    expect(ld.startDate).toMatch(iso)
    expect(ld.endDate).toMatch(iso)
    for (const sub of ld.subEvent) expect(sub.startDate).toMatch(iso)
    // Праздник длится до утра воскресенья — конец обязан быть позже начала.
    expect(new Date(ld.endDate).getTime()).toBeGreaterThan(new Date(ld.startDate).getTime())
  })

  it('событие без venue наследует место праздника, с venue — уточняет его', async () => {
    const { festivalJsonLd } = await loadSeo(true)
    const ld = festivalJsonLd(EVENTS) as { subEvent: { name: string; location: { name: string } }[] }

    const withVenue = ld.subEvent.find((s) => s.name === 'Город мастеров')!
    const withoutVenue = ld.subEvent.find((s) => s.name === 'Карнавальное шествие')!
    expect(withVenue.location.name).toBe('Городской парк, г. Малмыж')
    expect(withoutVenue.location.name).toBe('г. Малмыж')
  })

  // ⚠️ Площадка события — ОДНО правило (`lib/venues.ts` → `venueNameOf`).
  //
  // Раньше разметка брала СЫРОЕ поле `venue`, а карта и программа — нормализованное
  // (`venueNameOf`: края обрезаны, площадка из одних пробелов отброшена, при пустой
  // площадке берётся место проведения). То есть одно и то же событие показывало
  // своё место тремя разными способами: программа — «Парк», разметка — без
  // площадки вовсе, а площадка с пробелами попадала в разметку как «  Стадион  , г.
  // Малмыж». Замер 03.12 (промт КАРМАНА #1036).
  it('площадка в разметке — по общему правилу, а не сырое поле', async () => {
    const { festivalJsonLd } = await loadSeo(true)
    const ld = festivalJsonLd([
      { title: 'Концерт', startDate: '2026-07-25T11:00:00+03:00', venue: '  Стадион  ' },
      { title: 'Шествие', startDate: '2026-07-25T11:00:00+03:00', location: 'Центральная площадь' },
    ]) as { subEvent: { name: string; location: { name: string } }[] }

    // Пробелы по краям обрезаны — как на программе и на карте.
    expect(ld.subEvent.find((s) => s.name === 'Концерт')!.location.name).toBe('Стадион, г. Малмыж')
    // Площадки нет — берётся место проведения: то же, что показывает программа.
    expect(ld.subEvent.find((s) => s.name === 'Шествие')!.location.name).toBe(
      'Центральная площадь, г. Малмыж',
    )
  })

  // ⚠️ Начало праздника считается от `FEST_DATE_ISO`, а конец раньше был
  // написан руками. Две копии одного факта: при возврате праздника (правка
  // `FEST_DATE_ISO`, см. `AGENTS.md` §Режим сайта) начало уезжало на новую
  // дату, а конец оставался в 2026 году — и в JSON-LD получалось событие,
  // у которого конец РАНЬШЕ начала.
  it('конец праздника считается от той же даты, что и начало', async () => {
    const { festivalJsonLd } = await loadSeo(true, '2027-08-07')
    const ld = festivalJsonLd() as { startDate: string; endDate: string }

    expect(ld.startDate).toBe('2027-08-07T09:00:00+03:00')
    // Праздник идёт до утра воскресенья — конец = следующий день, 6 утра.
    expect(ld.endDate).toBe('2027-08-08T06:00:00+03:00')
    expect(new Date(ld.endDate).getTime()).toBeGreaterThan(new Date(ld.startDate).getTime())
  })

  it('при текущей дате праздника конец прежний — 6 утра воскресенья', async () => {
    const { festivalJsonLd } = await loadSeo(true)
    const ld = festivalJsonLd() as { startDate: string; endDate: string }

    expect(ld.startDate).toBe('2026-07-25T09:00:00+03:00')
    expect(ld.endDate).toBe('2026-07-26T06:00:00+03:00')
  })

  // ⚠️ НЕСУЩЕСТВУЮЩАЯ ДАТА ПРАЗДНИКА — ЭТО ЕЁ ОТСУТСТВИЕ (промт КАРМАНА
  // #1419, замер 06.12). Раньше конец праздника считался СВОИМ кодом
  // (`lib/seo.ts` → `nextDay`: `new Date(\`${iso}T00:00:00Z\`)`) — то есть в
  // проекте жил ВТОРОЙ разбор даты, и он **перекатывал** дату, как умеет
  // JavaScript: «2026-02-30» разбирается как 2 марта, и «следующий день»
  // вышел бы 3 марта. То есть `endDate` в разметке разошёлся бы с датой
  // праздника НА ДВА ДНЯ — молча, без ошибки.
  //
  // Теперь конец считает общий владелец (`lib/datetime.ts` → `nextDayIso`),
  // а несуществующая дата — это её отсутствие: конца просто нет. То же правило,
  // что уже живёт в этом же файле для событий афиши («конец раньше начала —
  // это не окончание, а его отсутствие»).
  it('несуществующая дата праздника — конца нет, а не сдвинутый конец', async () => {
    const { festivalJsonLd } = await loadSeo(true, '2026-02-30')
    const ld = festivalJsonLd() as { startDate: string; endDate?: string }

    expect(ld.startDate).toBe('2026-02-30T09:00:00+03:00')
    expect(ld.endDate).toBeUndefined()
  })

  // ⚠️ Перевёрнутый интервал события (промт КАРМАНА #935). В админке `endDate`
  // не проверяется против `startDate`, и редактор может сохранить конец раньше
  // начала. Такое событие попадало в разметку с `endDate` раньше `startDate` —
  // а такую разметку поисковик не считает корректной. Правило одно на
  // программу, карту и разметку (`lib/datetime.ts` → `eventEndMs`).
  it('у события с концом раньше начала в разметке остаётся только начало', async () => {
    const { festivalJsonLd } = await loadSeo(true)
    const ld = festivalJsonLd([
      {
        title: 'Концерт',
        startDate: '2026-07-25T11:00:00+03:00',
        endDate: '2026-07-25T10:00:00+03:00',
        venue: 'Стадион',
      },
    ]) as { subEvent: { startDate: string; endDate?: string }[] }

    expect(ld.subEvent[0]?.startDate).toBe('2026-07-25T11:00:00+03:00')
    expect(ld.subEvent[0]?.endDate).toBeUndefined()
  })

  it('у обычного события конец в разметке прежний', async () => {
    const { festivalJsonLd } = await loadSeo(true)
    const ld = festivalJsonLd(EVENTS) as { subEvent: { name: string; endDate?: string }[] }

    const withEnd = ld.subEvent.find((s) => s.name === 'Город мастеров')!
    expect(withEnd.endDate).toBe('2026-07-25T15:00:00+03:00')
    const withoutEnd = ld.subEvent.find((s) => s.name === 'Карнавальное шествие')!
    expect(withoutEnd.endDate).toBeUndefined()
  })
})

describe('programFaqJsonLd', () => {
  it('ответы непустые — Google требует видимый текст в каждом', async () => {
    const { programFaqJsonLd } = await loadSeo(true)
    const faq = programFaqJsonLd as { mainEntity: { name: string; acceptedAnswer: { text: string } }[] }

    expect(faq.mainEntity.length).toBeGreaterThan(0)
    for (const q of faq.mainEntity) {
      expect(q.name.trim()).not.toBe('')
      expect(q.acceptedAnswer.text.trim()).not.toBe('')
    }
  })

  it('при отмене первый вопрос отвечает «не состоится», а не датой', async () => {
    const { programFaqJsonLd } = await loadSeo(true)
    const faq = programFaqJsonLd as { mainEntity: { acceptedAnswer: { text: string } }[] }

    expect(faq.mainEntity[0].acceptedAnswer.text).toMatch(/не состоится/)
  })

  // ⚠️ Правило «на несостоявшемся празднике обещаний о цене нет» дошло до FAQ
  // только теперь. Сессия 27 убрала `offers` и `isAccessibleForFree` из
  // разметки праздника, а вопрос «Платный ли вход на праздник?» продолжал
  // отвечать «вход свободный» — то же обещание о цене, сказанное другими
  // словами, в двух копиях (разметка и видимый блок страницы).
  it('на отменённом празднике про вход не обещаем', async () => {
    const { programFaqJsonLd } = await loadSeo(true)
    const faq = programFaqJsonLd as { mainEntity: { name: string; acceptedAnswer: { text: string } }[] }

    const price = faq.mainEntity.find((q) => /вход/i.test(q.name))
    expect(price).toBeDefined()
    expect(price!.acceptedAnswer.text).not.toMatch(/свободн/)
  })

  it('в разметке отменённого праздника нет ни одного обещания о цене', async () => {
    const { programFaqJsonLd } = await loadSeo(true)

    expect(JSON.stringify(programFaqJsonLd)).not.toMatch(/свободн/)
    expect(JSON.stringify(programFaqJsonLd)).not.toMatch(/бесплатн/i)
  })

  it('при празднике в силе про вход сказано прямо', async () => {
    const { programFaqJsonLd } = await loadSeo(false)
    const faq = programFaqJsonLd as { mainEntity: { name: string; acceptedAnswer: { text: string } }[] }

    const price = faq.mainEntity.find((q) => /вход/i.test(q.name))
    expect(price).toBeDefined()
    expect(price!.acceptedAnswer.text).toMatch(/свободн/)
  })

  // Видимый блок «Частые вопросы» на /program и разметка FAQPage берут один
  // список — разойтись им больше негде. Раньше список был написан дважды.
  it('видимый блок и разметка берут один и тот же список', async () => {
    const { programFaq, programFaqJsonLd, programFaqAnswerText } = await loadSeo(true)

    expect(programFaqJsonLd.mainEntity).toHaveLength(programFaq.length)
    programFaq.forEach((item, index) => {
      expect(programFaqJsonLd.mainEntity[index]!.name).toBe(item.question)
      expect(programFaqJsonLd.mainEntity[index]!.acceptedAnswer.text).toBe(
        programFaqAnswerText(item),
      )
    })
  })

  it('телефоны в ответе остаются текстом для разметки', async () => {
    const { programFaq, programFaqAnswerText } = await loadSeo(true)
    const participation = programFaq.find((item) => /карнавал/i.test(item.question))

    expect(participation).toBeDefined()
    expect(programFaqAnswerText(participation!)).toContain('(83347) 2‑22‑28')
    expect(programFaqAnswerText(participation!)).not.toMatch(/tel:/)
  })
})

// ── JSON-LD: разрыв тега <script> (разбор #832) ───────────────────────────────
//
// ⚠️ ГДЕ БЫЛА ДЫРА. Разметка вставляется через `dangerouslySetInnerHTML`, а
// содержимое `<script>` — это текст до первого `</script>`. `JSON.stringify`
// экранирует кавычки, но НЕ экранирует `<`: название события с `</script>`
// закрывало тег прямо в разметке, а дальше шёл исполняемый HTML.
//
// Название события вводит редактор в админке (Payload) — то есть это данные,
// которые может ввести человек с правами редактора, а не только админ.
// На сайте нет `script-src` в CSP (директива снята осознанно, см.
// `next.config.js`), так что защиты сверху нет.
//
// Проверка здесь — на ЗНАЧЕНИЕ: JSON-парсер разбирает `\u003c` обратно в '<',
// поэтому смысл разметки не меняется, меняется только безопасная запись.

describe('jsonLdScript', () => {
  it('не даёт разорвать тег script названием события', async () => {
    const { jsonLdScript } = await loadSeo(true)
    const hostile = 'Обычное </script><script>alert(1)</script>'
    const html = jsonLdScript({ '@type': 'Festival', subEvent: [{ name: hostile }] })

    expect(html).not.toContain('</script>')
    expect(html).toContain('\\u003c/script>')
  })

  it('значение полей не меняется', async () => {
    const { jsonLdScript } = await loadSeo(true)
    const hostile = 'Обычное </script><script>alert(1)</script>'
    const parsed = JSON.parse(jsonLdScript({ '@type': 'Festival', subEvent: [{ name: hostile }] }))

    expect(parsed.subEvent[0].name).toBe(hostile)
    expect(parsed['@type']).toBe('Festival')
  })

  it('обычная разметка остаётся разметкой', async () => {
    const { jsonLdScript } = await loadSeo(true)
    const html = jsonLdScript({ '@type': 'Festival', name: 'Обычное название' })

    expect(JSON.parse(html).name).toBe('Обычное название')
    expect(html).toBe('{"@type":"Festival","name":"Обычное название"}')
  })
})
