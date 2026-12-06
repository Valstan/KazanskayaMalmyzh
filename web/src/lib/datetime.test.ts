import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import {
  calendarDateExists,
  eventEndMs,
  eventInterval,
  formatMoscowDate,
  formatMoscowTime,
  formatTimeRange,
  isoCalendarDate,
  nextDayIso,
  parseDateMs,
} from './datetime'
import { callersOf, codeOnly, codeOnlyOf, ruleOffenders, withoutComments } from './testSupport'

// Правило «часы праздника — московские» теперь одно: раньше копия форматтера
// стояла и в `lib/venues.ts` (карта), и в `ProgramLive.tsx` (программа). Тест
// держит формат: смена опций ломает афишу тихо — время просто становится
// другим, и заметить это можно только глазами на странице.

const UTC_9 = Date.parse('2026-07-25T06:00:00Z')
const UTC_15 = Date.parse('2026-07-25T12:00:00Z')

describe('время по Москве', () => {
  it('часы и минуты — по московскому времени', () => {
    expect(formatMoscowTime(new Date(UTC_9))).toBe('09:00')
  })

  it('время берётся по Москве, а не по времени машины', () => {
    // 22:30 UTC — это уже следующие сутки в Малмыже.
    expect(formatMoscowTime(new Date('2026-07-25T22:30:00Z'))).toBe('01:30')
    expect(formatMoscowDate(new Date('2026-07-25T22:30:00Z'))).toBe('26 июля 2026 г.')
  })

  it('дата — день, месяц, год', () => {
    expect(formatMoscowDate(new Date(UTC_9))).toBe('25 июля 2026 г.')
  })

  it('интервал — с коротким тире, как в афише', () => {
    expect(formatTimeRange(UTC_9, UTC_15)).toBe('09:00–15:00')
  })

  it('точечное событие — без интервала', () => {
    expect(formatTimeRange(UTC_9, null)).toBe('09:00')
  })
})

describe('разбор даты', () => {
  it('разбирает дату с часовым поясом', () => {
    expect(parseDateMs('2026-07-25T09:00:00+03:00')).toBe(Date.parse('2026-07-25T09:00:00+03:00'))
  })

  // Правило одно: пустое и неразбираемое — это ОТСУТСТВИЕ даты, а не «нулевое
  // время». Раньше разбор был написан дважды (карта и программа), и одна из
  // копий не проверяла пустое значение.
  it('пустое и неразбираемое — отсутствие даты', () => {
    expect(parseDateMs('')).toBeNull()
    expect(parseDateMs(null)).toBeNull()
    expect(parseDateMs(undefined)).toBeNull()
    expect(parseDateMs('вчера')).toBeNull()
  })
})

// ── Окончание события: конец позже начала (промт КАРМАНА #935) ───────────────
//
// ⚠️ ЗАЧЕМ. В админке поле `endDate` не проверяется против `startDate`
// (`collections/Events.ts` — у `endDate` нет `validate`), и редактор может
// сохранить конец раньше начала. Правило одно на программу, карту и разметку:
// конец раньше начала — это не окончание, а его отсутствие.

describe('окончание события', () => {
  const start = Date.parse('2026-07-25T09:00:00+03:00')

  it('конец позже начала — окончание есть', () => {
    expect(eventEndMs(start, Date.parse('2026-07-25T15:00:00+03:00'))).toBe(
      Date.parse('2026-07-25T15:00:00+03:00'),
    )
  })

  it('конец раньше начала — окончания нет (иначе «11:00–10:00»)', () => {
    expect(eventEndMs(start, Date.parse('2026-07-25T08:00:00+03:00'))).toBeNull()
  })

  it('окончания нет — окончания нет', () => {
    expect(eventEndMs(start, null)).toBeNull()
    expect(eventEndMs(null, start)).toBeNull()
    expect(eventEndMs(null, null)).toBeNull()
  })

  it('интервал с перевёрнутым концом печатается как точечное событие', () => {
    expect(formatTimeRange(start, eventEndMs(start, Date.parse('2026-07-25T08:00:00+03:00')))).toBe(
      '09:00',
    )
  })

  it('корректный интервал не меняется', () => {
    const end = Date.parse('2026-07-25T15:00:00+03:00')
    expect(formatTimeRange(start, eventEndMs(start, end))).toBe('09:00–15:00')
  })
})

// ── Интервал события — одна функция (промт КАРМАНА #979) ────────────────────
//
// ⚠️ ЗАЧЕМ. Правило «конец позже начала» применялось к трём местам, но
// НЕ ОДИНАково: карта и разметка применяли его к выводу, а программа — только
// к статусу («идёт сейчас»), а видимый интервал печатала сырым `endDate`.
// Замерено 03.12 рендером программы: событие с началом 11:00 и концом 10:00
// печаталось как «11:00–10:00» — то есть дефект, объявленный закрытым в
// раунде #935, жил там, где человек его читает.
//
// Теперь интервал — одна функция `eventInterval`, а сторож ниже не даёт
// собрать интервал в другом месте.

describe('интервал события', () => {
  it('корректный интервал: начало, окончание и строка', () => {
    const interval = eventInterval('2026-07-25T09:00:00+03:00', '2026-07-25T15:00:00+03:00')
    expect(interval?.start).toBe(Date.parse('2026-07-25T09:00:00+03:00'))
    expect(interval?.end).toBe(Date.parse('2026-07-25T15:00:00+03:00'))
    expect(interval?.time).toBe('09:00–15:00')
  })

  it('конец раньше начала — окончания нет, строка точечная', () => {
    const interval = eventInterval('2026-07-25T11:00:00+03:00', '2026-07-25T10:00:00+03:00')
    expect(interval?.end).toBeNull()
    expect(interval?.time).toBe('11:00')
  })

  it('без окончания — точечное событие', () => {
    const interval = eventInterval('2026-07-25T09:00:00+03:00', null)
    expect(interval?.end).toBeNull()
    expect(interval?.time).toBe('09:00')
  })

  it('нераспознанное начало — интервала нет', () => {
    expect(eventInterval('вчера', '2026-07-25T15:00:00+03:00')).toBeNull()
    expect(eventInterval('', null)).toBeNull()
    expect(eventInterval(null, undefined)).toBeNull()
  })
})

// ── Сторож: интервал собирается в одном месте ───────────────────────────────//
// ⚠️ ЗАЧЕМ СТОРОЖ. Правило применялось к трём местам и разошлось именно
// потому, что вывод интервала можно было собрать в любом из них. Сторож не
// даёт `formatTimeRange` и `eventEndMs` появиться где-то ещё: интервал —
// это `eventInterval`, и всё.
//
// ⚠️ ПРАВИЛО ЧТЕНИЯ — ИЗ ОБЩЕГО МЕСТА (промт КАРМАНА #1292). Раньше проверка
// «кто вызывает функцию» была написана руками здесь и читала исходник ВМЕСТЕ с
// комментариями: то есть упоминание имени в комментарии выглядело как вызов,
// а правило проверяло не факт («здесь вызывают»), а одно написание. Теперь
// вызовы находятся по КОДУ, обход и путь в отчёте — из `lib/testSupport.ts`
// (там же: `callersOf`, `ruleOffenders`).

const SRC_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const DATETIME_OWNER = resolve(SRC_ROOT, 'lib/datetime.ts')

describe('интервал собирается в одном месте', () => {
  it('formatTimeRange вызывается только в общем модуле', () => {
    expect(callersOf(SRC_ROOT, 'formatTimeRange', [DATETIME_OWNER])).toEqual([])
  })

  it('eventEndMs вызывается только в общем модуле', () => {
    expect(callersOf(SRC_ROOT, 'eventEndMs', [DATETIME_OWNER])).toEqual([])
  })

  it('интервал берётся одним вызовом — eventInterval', () => {
    // Программа, карта и разметка — три места, и все три берут общее правило.
    expect(callersOf(SRC_ROOT, 'eventInterval', [DATETIME_OWNER]).sort()).toEqual([
      'app/(frontend)/_components/ProgramLive.tsx',
      'lib/seo.ts',
      'lib/venues.ts',
    ])
  })
})

// ── Обход сторожа: любое написание копии — нарушение ─────────────────────────
//
// Таблица примеров (линза §3, стык 28): правило проверки само проверяется —
// иначе дыра в нём живёт тихо. Раньше правила «кто вызывает» не имели такой
// таблицы, и читались как комментарии — то есть сторож проверял не факт.

describe('обход сторожа: вызов находится по коду, а не по упоминанию', () => {
  it('вызов в коде — вызов', () => {
    expect(callersOf(SRC_ROOT, 'eventInterval', [DATETIME_OWNER]).length).toBeGreaterThan(0)
  })

  it('упоминание в комментарии — не вызов', () => {
    // Тот же код, но вызов спрятан в комментарий: правило его не видит.
    const commented = '// eventInterval(e.startDate, e.endDate)\nconst a = 1'
    expect(/eventInterval\s*\(/.test(withoutComments(commented))).toBe(false)
  })
})


// ── Календарная дата — одна проверка (промт КАРМАНА #979) ───────────────────
//
// ⚠️ ЗАЧЕМ. Проверка «существует ли такая дата» была написана дважды: в
// `lib/site.ts` → `parseFestDate` (дата праздника) и в `lib/ingest.ts` →
// `calendarDateExists` (дата из тела запроса). Копии разъезжаются молча: правило
// есть, а какая из двух сработает — зависит от того, чей файл правили первым.
// Теперь проверка одна, а сторож ниже не даёт ей размножиться снова.

describe('календарная дата', () => {
  it('существующая дата — существует', () => {
    expect(calendarDateExists(2026, 7, 25)).toBe(true)
    expect(calendarDateExists(2026, 2, 28)).toBe(true)
    expect(calendarDateExists(2024, 2, 29)).toBe(true)
  })

  it('несуществующая дата — не существует', () => {
    // 30 февраля: JavaScript разбирает такую дату молча, пересчитав её на 2 марта.
    expect(calendarDateExists(2026, 2, 30)).toBe(false)
    expect(calendarDateExists(2025, 2, 29)).toBe(false)
    expect(calendarDateExists(2026, 13, 1)).toBe(false)
    expect(calendarDateExists(2026, 0, 1)).toBe(false)
    expect(calendarDateExists(2026, 1, 32)).toBe(false)
    expect(calendarDateExists(2026, 1, 0)).toBe(false)
  })

  it('проверка написана в одном месте', () => {
    const offenders = ruleOffenders(
      SRC_ROOT,
      (code) => /getUTCMonth\(\)\s*\+\s*1\s*===/.test(code),
      { allowed: [DATETIME_OWNER] },
    )
    expect(offenders).toEqual([])
  })

  it('проверку календаря зовёт приёмник, а дата праздника — через владельца', () => {
    // Проверка существования календарной даты — одна на проект
    // (`calendarDateExists`), и прямой вызов у неё один: приёмник
    // (`lib/ingest.ts`). Дата праздника (`lib/site.ts`) и конец праздника
    // (`lib/seo.ts`) берут её через владельца ISO-разбора (`isoCalendarDate`) —
    // то есть правило одно, а своей копии проверки в проекте нет.
    // Прежде конец праздника разбирал дату СВОИМ кодом, без проверки
    // календаря, и потому перекатывал
    // несуществующую дату на два дня. Теперь конец праздника считает общий
    // владелец, и проверка календара — одна на всех троих.
    expect(callersOf(SRC_ROOT, 'calendarDateExists', [DATETIME_OWNER]).sort()).toEqual([
      'lib/ingest.ts',
    ])
  })

  // ⚠️ Разбор ISO-даты — один на проект. Раньше одно и то же правило (регулярка
  // года-месяца-дня + проверка календаря) было написано ДВАЖДЫ: в
  // `lib/site.ts` → `parseFestDate` и в `lib/seo.ts` → `nextDay` — и после
  // починки «второго разбора даты» копия переехала в `lib/datetime.ts`, то есть
  // две копии одного правила разъехались бы при первой же правке.
  it('ISO-дату разбирает владелец, а потребители берут её у него', () => {
    expect(callersOf(SRC_ROOT, 'isoCalendarDate', [DATETIME_OWNER]).sort()).toEqual([
      'lib/site.ts',
    ])
  })

  // ⚠️ КТО СЧИТАЕТ СЛЕДУЮЩИЙ ДЕНЬ (промт КАРМАНА #1419). Раньше конец
  // праздника в разметке (`lib/seo.ts`) считался СВОИМ кодом:
  // `new Date(...)` с датой праздника, — то есть в проекте жил **второй разбор
  // даты**, и он **перекатывал** несуществующую дату на два дня. Теперь
  // следующий день считает владелец (`nextDayIso`, а он — через общую проверку
  // календаря), и разметка берёт его у владельца.
  it('конец праздника считает общий владелец, а не свой разбор даты', () => {
    expect(callersOf(SRC_ROOT, 'nextDayIso', [DATETIME_OWNER])).toEqual(['lib/seo.ts'])
  })
})

// ── Следующий день — по общему правилу календаря (промт КАРМАНА #1419) ───────
//
// ⚠️ БЫЛО. Конец праздника в разметке (`lib/seo.ts` → `nextDay`) считался СВОИМ
// кодом: `new Date(\`${iso}T00:00:00Z\`)`. JavaScript перекатывает такую дату
// ТИХО: «2026-02-30» разбирается как 2 марта, и «следующий день» вышел бы
// 3 марта — то есть `endDate` в JSON-LD разошёлся бы с датой праздника на два
// дня. То есть в проекте жил ВТОРОЙ разбор даты (первый — `lib/site.ts` →
// `parseFestDate`, с проверкой календаря), и про него никто не знал.
//
// Теперь правило одно — `nextDayIso`: календарная дата проходит проверку
// `calendarDateExists`, а несуществующая дата — это ЕЁ ОТСУТСТВИЕ (`null`),
// а не сдвинутый день.
describe('следующий день', () => {
  // ⚠️ Разбор ISO-даты — один на проект (`isoCalendarDate`): строка разбирается
  // в компоненты, дата проверяется на существование, а несуществующая дата —
  // это её ОТСУТСТВИЕ. Раньше то же правило было написано дважды: в
  // `lib/site.ts` → `parseFestDate` и в `lib/seo.ts` → `nextDay`, — и второе
  // перекатывало дату по-своему (промт КАРМАНА #1419).
  it('ISO-дата разбирается в компоненты', () => {
    expect(isoCalendarDate('2026-07-25')).toEqual({
      year: 2026,
      month: 7,
      day: 25,
      weekday: 6,
    })
    // День недели — как у `Date.getUTCDay()`: 0 — воскресенье.
    expect(isoCalendarDate('2026-07-26')?.weekday).toBe(0)
    expect(isoCalendarDate('2024-02-29')?.weekday).toBe(4)
  })

  it('несуществующая ISO-дата — её отсутствие', () => {
    expect(isoCalendarDate('2026-02-30')).toBeNull()
    expect(isoCalendarDate('2025-02-29')).toBeNull()
    expect(isoCalendarDate('2026-13-01')).toBeNull()
    expect(isoCalendarDate('2026-00-10')).toBeNull()
    expect(isoCalendarDate('2026-04-31')).toBeNull()
  })

  it('не ISO-строка — её отсутствие', () => {
    expect(isoCalendarDate('')).toBeNull()
    expect(isoCalendarDate('вчера')).toBeNull()
    expect(isoCalendarDate('2026-7-25')).toBeNull()
    expect(isoCalendarDate('2026-07-25T09:00:00+03:00')).toBeNull()
  })

  it('следующий день настоящей даты — как был', () => {
    expect(nextDayIso('2026-07-25')).toBe('2026-07-26')
    // Через конец месяца и через конец года — тоже.
    expect(nextDayIso('2026-07-31')).toBe('2026-08-01')
    expect(nextDayIso('2026-12-31')).toBe('2027-01-01')
    // 29 февраля — в високосном году.
    expect(nextDayIso('2024-02-28')).toBe('2024-02-29')
    expect(nextDayIso('2024-02-29')).toBe('2024-03-01')
  })

  // ⚠️ ГЛАВНЫЙ КРАСНЫЙ ТЕСТ РАУНДА: несуществующая дата — это её отсутствие,
  // а не перекат на два дня.
  it('несуществующая дата — следующего дня нет', () => {
    expect(nextDayIso('2026-02-30')).toBeNull()
    expect(nextDayIso('2025-02-29')).toBeNull()
    expect(nextDayIso('2026-13-01')).toBeNull()
    expect(nextDayIso('2026-00-10')).toBeNull()
    expect(nextDayIso('2026-04-31')).toBeNull()
  })

  it('не дата — следующего дня нет', () => {
    expect(nextDayIso('')).toBeNull()
    expect(nextDayIso('вчера')).toBeNull()
    expect(nextDayIso('2026-7-25')).toBeNull()
    expect(nextDayIso('2026-07-25T09:00:00+03:00')).toBeNull()
  })
})

// ── Обход сторожа: проверка календарной даты написана в одном месте ─────────
//
// Таблица примеров (линза §3, стык 28): правило проверки само проверяется.

describe('обход сторожа: проверка календарной даты — одна', () => {
  it.each([
    ['const m = probe.getUTCMonth() + 1 === month', true],
    ['const m = probe.getUTCMonth()+1===month', true],
    ['const m = probe.getUTCMonth() + 1', false],
    ['const m = parsed.getUTCMonth() + 1', false],
    ['// const m = probe.getUTCMonth() + 1 === month', false],
  ])('написание %s → нарушение: %s', (snippet, expected) => {
    const detected = /getUTCMonth\(\)\s*\+\s*1\s*===/.test(withoutComments(snippet))
    expect(detected).toBe(expected)
  })
})

// ── Сторож: разбор даты живёт у владельца (промт КАРМАНА #1419) ──────────────
//
// ⚠️ ЗАЧЕМ СТОРОЖ. «Разбор даты в проекте один» было ПРАВИЛОМ, а не
// проверкой: владелец (`lib/datetime.ts` → `parseDateMs`) был один, но рядом
// жили места, которые правило ОБХОДИЛИ и разбирали дату своим кодом:
//
//   • `lib/seo.ts` → `nextDay` — `new Date(\`${iso}T00:00:00Z\`)`, без проверки
//     календаря: несуществующая дата **перекатывалась** на два дня;
//   • `app/(frontend)/_components/Countdown.tsx` — `new Date(startIso).getTime()`:
//     на негодной дате это `NaN`, а `NaN <= 0` — `false`, то есть отсчёт не
//     гасился и печатал «NaN дней».
//
// Это ровно тот класс, что закрывали в раундах #1411 (карта сайта) и #1397
// (приёмник): не «правило написано в нескольких местах», а «место, которое его
// обходит». Сторож ниже не даёт появиться ТРЕТЬЕМУ.
//
// ⚠️ ЧТО ИМЕННО ЛОВИТСЯ. В JavaScript разбор значения в дату делают ДВЕМЯ
// формами, и сторож обязан знать обе:
//   • `new Date(значение)` — с АРГУМЕНТОМ. `new Date()` (без аргумента) — это
//     «сейчас», а не разбор, и оно в проекте законно (хук даты публикации,
//     чужой счётчик Метрики);
//   • `Date.parse(значение)` — вторая форма разбора, и она в проекте законно
//     не встречается.
//
// ⚠️ ДЫРА, КОТОРУЮ ЗАКРЫЛ ЭТОТ РАУНД (промт КАРМАНА #1419). Сторож знал ТОЛЬКО
// первую форму: `Date.parse(doc.updatedAt)` проходил молча, то есть отчёт был
// зелёным при фактическом нарушении. Это ровно тот класс, что закрывали в
// раундах #1334 и #1357: «правило проверки знал не весь сторож».
//
// ⚠️ И ЛИТЕРАЛ — НЕ КОД. Разбор ищется в КОДЕ, а не в данных: строка
// 'Date.parse(' внутри текста разбором не является. Поэтому файлы читаются
// правилом `codeOnlyOf` (код без комментариев и без строковых литералов) —
// иначе сторож давал бы ложный красный.
//
// ⚠️ СПИСОК ФАЙЛОВ — С ПРИЧИНОЙ У КАЖДОГО. Список не «где мимо», а «где правило
// объявлено»: владелец и места, где разбор объявлен СВОИМ (другим) правилом —
// каждая со своим объяснением. Новый файл с разбором даты — нарушение, и
// чтобы он стал разрешённым, надо сказать почему.

/** Разбор даты разрешён здесь — и вот почему. */
const DATE_PARSING_ALLOWED: { file: string; why: string }[] = [
  { file: 'lib/datetime.ts', why: 'владелец правил дат' },
  { file: 'lib/ingest.ts', why: 'приёмник: свой набор форматов даты, не только ISO' },
  { file: 'lib/sitemapDates.ts', why: 'миллисекунды из разбора владельца → Date' },
  { file: 'app/(frontend)/_components/PostDate.tsx', why: 'миллисекунды из разбора владельца → Date' },
  { file: 'app/(frontend)/_components/ProgramLive.tsx', why: 'миллисекунды из разбора владельца → Date' },
]

/**
 * Разбор значения в дату — ЛЮБОЙ из двух форм.
 *
 * `new Date(значение)` — с аргументом; `Date.parse(значение)` — всегда разбор.
 */
const parsesDate = (code: string): boolean =>
  /\bnew\s+Date\s*\(\s*[^)\s]/.test(code) || /(?<![\w$.])Date\s*\.\s*parse\s*\(/.test(code)

describe('разбор даты живёт у владельца', () => {
  it('новых мест разбора даты нет', () => {
    const offenders = ruleOffenders(SRC_ROOT, parsesDate, {
      allowed: DATE_PARSING_ALLOWED.map((entry) => resolve(SRC_ROOT, entry.file)),
      read: codeOnlyOf,
    })
    expect(offenders).toEqual([])
  })

  // Таблица примеров (линза §3, стык 28): правило проверки само проверяется.
  it.each([
    ['new Date(value)', true],
    ['new Date(`2026-07-25`)', true],
    ['new Date ("2026-07-25")', true],
    ['new Date(ms)', true],
    ['new Date()', false],
    ['const now = Date.now()', false],
    ['// new Date(value)', false],
    // Вторая форма разбора — её сторож раньше не знал.
    ['Date.parse(value)', true],
    ['Date.parse(doc.updatedAt)', true],
    ['Date . parse (value)', true],
    ['// Date.parse(value)', false],
    ['const d = other.Date.parse(value)', false],
  ])('написание %s → разбор: %s', (snippet, expected) => {
    expect(parsesDate(codeOnly(snippet))).toBe(expected)
  })

  // ⚠️ ЛИТЕРАЛ — НЕ РАЗБОР. Строка с текстом разбора — это данные, а не код:
  // сторож не должен считать её нарушением (иначе он врёт в красную сторону).
  it('строка с текстом разбора — не разбор', () => {
    expect(parsesDate(codeOnly("const hint = 'Date.parse(value)'"))).toBe(false)
    expect(parsesDate(codeOnly('const hint = "new Date(value)"'))).toBe(false)
  })
})
