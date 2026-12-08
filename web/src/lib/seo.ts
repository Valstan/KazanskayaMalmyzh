import {
  SITE_URL,
  SITE_NAME,
  FEST_DATE_ISO,
  FEST_DATE_SHORT,
  FEST_DATE_SHORT_YEAR,
  FEST_DATE_WEEKDAY,
  FEST_DATE_YEAR,
  FEST_CANCELLED,
  FEST_CANCEL_LEAD,
  FEST_CANCEL_NOTE,
  ORG_PHONE_CARNIVAL,
  ORG_PHONE_TRADE,
} from './site'

import { eventInterval, nextDayIso } from './datetime'
import type { FestivalEvent } from './festivalEvent'
import { decorPath } from './decorPhotos'
import { venueNameOf } from './venues'

// SEO/GEO-пакет #051: JSON-LD праздника. Один источник для главной и /program,
// чтобы разметка не расходилась. Факты подтверждены афишей-2026 (пост РЦКД
// -217788511_5327) и газетой района — см. docs/CONTENT_SOURCES.md.

// Праздник идёт с 9 утра субботы до утра воскресенья (МСК).
const FEST_START = `${FEST_DATE_ISO}T09:00:00+03:00`

// ⚠️ Конец праздника — ТОЖЕ от даты, а не литералом.
//
// Раньше начало считалось от `FEST_DATE_ISO`, а конец был написан руками
// ('2026-07-26T06:00:00+03:00'). Две копии одного факта разъезжаются при
// первой же смене даты: возврат праздника (правка `FEST_DATE_ISO`, см.
// `AGENTS.md` §Режим сайта) увёл бы начало на новую дату, а конец остался бы в
// 2026 году. В JSON-LD получалось событие, у которого `endDate` РАНЬШЕ
// `startDate` — а это ровно то, что проверяет `seo.test.ts`.
//
// Конец = следующий день в 6 утра: праздник идёт с 9 утра субботы до утра
// воскресенья. Значение не изменилось — дата праздника прежняя.
//
// ⚠️ СЛЕДУЮЩИЙ ДЕНЬ СЧИТАЕТ ОБЩИЙ ВЛАДЕЛЕЦ (`lib/datetime.ts` → `nextDayIso`).
// Раньше здесь стоял СВОЙ разбор даты — `new Date(\`${iso}T00:00:00Z\`)`,
// то есть в проекте жил **второй разбор даты**, и он **перекатывал** дату, как
// умеет JavaScript: «2026-02-30» разбирается как 2 марта, и «следующий день»
// вышел бы 3 марта. То есть `endDate` в разметке разошёлся бы с датой
// праздника **на два дня** — молча, без ошибки и без записи в журнал.
//
// Теперь несуществующая дата — это её ОТСУТСТВИЕ: следующего дня нет, и
// окончания в разметке тоже нет. То же правило, что уже живёт в этом же
// файле для событий афиши («конец раньше начала — это не окончание, а его
// отсутствие»).
const FEST_END_DATE = nextDayIso(FEST_DATE_ISO)
const FEST_END = FEST_END_DATE === null ? null : `${FEST_END_DATE}T06:00:00+03:00`

const PLACE = {
  '@type': 'Place',
  name: 'г. Малмыж',
  address: {
    '@type': 'PostalAddress',
    addressLocality: 'Малмыж',
    addressRegion: 'Кировская область',
    addressCountry: 'RU',
  },
}

const DESCRIPTION =
  'Главный праздник Малмыжского района: карнавальное шествие по теме года, «Город мастеров», «Этногород», торговые ряды, вечерняя программа и фейерверк.'

/**
 * JSON-LD для вставки в `<script type="application/ld+json">`.
 *
 * ⚠️ ЗАЧЕМ ЭКРАНИРУЕМ '<' (разбор #832). Разметка вставляется через
 * `dangerouslySetInnerHTML`, а содержимое `<script>` — это текст до первого
 * `</script>`. `JSON.stringify` экранирует кавычки и переводы строк, но НЕ
 * экранирует `<`: строка вида `X</script><script>alert(1)</script>` в JSON
 * остаётся с «сырым» `</script>` — и тег закрывается прямо в разметке.
 *
 * Название события приходит из админки (Payload), то есть это данные, которые
 * может ввести редактор: разрыв тега превращает содержимое JSON-LD в исполняемый
 * HTML на публичной странице. На сайте нет `script-src` в CSP (директива снята
 * осознанно — см. `next.config.js`), так что защиты сверху нет.
 *
 * Экранирование '<': JSON-парсер разбирает `\u003c` обратно в '<', поэтому
 * ЗНАЧЕНИЕ полей не меняется — меняется только безопасная запись в разметку.
 * Проверено: `JSON.parse(экранированного).name === исходное`.
 */
export const jsonLdScript = (data: unknown): string =>
  JSON.stringify(data).replace(/</g, '\\u003c')

/**
 * Festival Event; subEvents — опубликованные события афиши из Payload.
 * При отмене — `EventCancelled` с сохранённой исходной датой (требование
 * Google для отменённых событий) и без offers: «бесплатный вход» на
 * несостоявшийся праздник — противоречие.
 *
 * ⚠️ Форма события — из общего места (`lib/festivalEvent.ts` → `FestivalEvent`):
 * раньше она была объявлена здесь своей копией, а ещё в двух модулях, и копии
 * разъезжались по мелочам (линза §2). Имени-второго-пути нет: потребители
 * берут форму у владельца.
 */
export function festivalJsonLd(subEvents: FestivalEvent[] = []) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Festival',
    name: `${SITE_NAME} — ${FEST_DATE_YEAR}`,
    startDate: FEST_START,
    // Окончание — по общему правилу (`lib/datetime.ts` → `nextDayIso`):
    // несуществующая дата праздника — это её отсутствие, и тогда окончания
    // нет. Для настоящей даты вывод прежний, побайтно.
    ...(FEST_END === null ? {} : { endDate: FEST_END }),
    eventStatus: FEST_CANCELLED ? 'https://schema.org/EventCancelled' : 'https://schema.org/EventScheduled',
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    location: PLACE,
    image: [`${SITE_URL}${decorPath('afisha-2026.jpg')}`, `${SITE_URL}${decorPath('logo.png')}`],
    description: FEST_CANCELLED ? `${FEST_CANCEL_LEAD} ${FEST_CANCEL_NOTE} ${DESCRIPTION}` : DESCRIPTION,
    url: SITE_URL,
    // «Бесплатный вход» — это то же самое утверждение, что и `offers` с ценой
    // 0. На несостоявшемся празднике оба противоречат: праздника нет, а мы
    // обещаем и бесплатный вход, и отсутствие `offers`. Правило одно —
    // «на несостоявшемся празднике обещаний о цене нет» — и применяется к
    // обоим полям сразу. Раньше оно действовало только на `offers`, а
    // `isAccessibleForFree` оставалось в разметке отменённого праздника:
    // то же самое обещание, сказанное другими словами.
    ...(FEST_CANCELLED
      ? {}
      : {
          isAccessibleForFree: true,
          offers: {
            '@type': 'Offer',
            price: 0,
            priceCurrency: 'RUB',
            availability: 'https://schema.org/InStock',
            url: SITE_URL,
          },
        }),
    organizer: {
      '@type': 'Organization',
      name: 'Оргкомитет «Ярмарки Казанской» (Малмыжский район)',
      url: SITE_URL,
    },
    ...(subEvents.length > 0
      ? {
          subEvent: subEvents.map((e) => {
            // Окончание — по общему правилу (`lib/datetime.ts` → `eventInterval`):
            // конец раньше начала — это не окончание, а его отсутствие. Без
            // этого в разметку попадало событие с `endDate` раньше `startDate`
            // (замер 03.12) — такую разметку поисковик не считает корректной.
            const interval = eventInterval(e.startDate, e.endDate)
            // Площадка — по общему правилу (`lib/venues.ts` → `venueNameOf`).
            //
            // ⚠️ Раньше здесь стояло СЫРОЕ поле `e.venue`, а карта и программа
            // брали нормализованное (`venueNameOf`: края обрезаны, площадка из
            // одних пробелов отброшена, при пустой площадке берётся место
            // проведения). То есть одно и то же событие показывало своё место
            // тремя способами: программа — «Парк», разметка — вовсе без
            // площадки, а площадка с пробелами попадала в разметку как
            // «  Стадион  , г. Малмыж» (замер 03.12, промт КАРМАНА #1036).
            const venue = venueNameOf(e)
            return {
              '@type': 'Event',
              name: e.title,
              ...(e.summary ? { description: e.summary } : {}),
              startDate: e.startDate,
              ...(interval && interval.end !== null ? { endDate: e.endDate } : {}),
              eventStatus: FEST_CANCELLED
                ? 'https://schema.org/EventCancelled'
                : 'https://schema.org/EventScheduled',
              location: venue ? { ...PLACE, name: `${venue}, г. Малмыж` } : PLACE,
            }
          }),
        }
      : {}),
  }
}

// ── Частые вопросы /program — ОДИН список на два места ──────────────────────
//
// Раньше список был написан дважды: отдельно для JSON-LD (`FAQPage`) и отдельно
// видимым блоком «Частые вопросы» на странице. Копии разошлись — и разошлись
// именно по правилу отмены праздника:
//
//   • в `festivalJsonLd` обещание бесплатного входа снималось (сессия 27:
//     `offers` и `isAccessibleForFree`), а в FAQ вопрос «Платный ли вход на
//     праздник?» продолжал отвечать «вход на все площадки праздника свободный».
//     То же самое обещание о цене, сказанное другими словами, — на
//     несостоявшемся празднике обещаний о цене нет (правило владельца);
//   • вопросы и формулировки в копиях отличались словами, хотя отвечали на
//     одно и то же.
//
// Теперь список один, и обе копии берут ответы из него: разойтись им больше
// негде. Видимая копия при этом сохраняет кликабельные телефоны: ответ —
// последовательность кусков, где телефон — отдельный кусок (номер в JSON-LD
// отдаётся текстом, в странице — ссылкой `tel:`).

/** Куск ответа: текст либо телефон (в JSON-LD — текстом, в странице — ссылкой). */
export type ProgramFaqChunk =
  | { text: string }
  | { phone: { label: string; tel: string } }

export type ProgramFaqItem = {
  question: string
  answer: ProgramFaqChunk[]
}

/** Ответ одним текстом — так он идёт в JSON-LD (`FAQPage` требует текст). */
export const programFaqAnswerText = (item: ProgramFaqItem): string =>
  item.answer.map((chunk) => ('text' in chunk ? chunk.text : chunk.phone.label)).join('')

/**
 * Правило об отмене праздника для вопроса о цене входа — ОДНО на все копии.
 *
 * На несостоявшемся празднике обещаний о цене нет: праздника не будет, значит
 * и «вход бесплатный» обещать нельзя. Это то же правило, что убирает `offers`
 * и `isAccessibleForFree` в `festivalJsonLd`, — просто раньше оно до FAQ не
 * дошло, и поисковик видел «отменено» и «вход свободный» одновременно.
 */
const ENTRY_PRICE_ANSWER: ProgramFaqChunk[] = FEST_CANCELLED
  ? [
      {
        text: `Праздник ${FEST_DATE_YEAR} года не состоялся, поэтому вопрос о цене входа неактуален. О новой дате сообщим на сайте.`,
      },
    ]
  : [{ text: 'Нет, вход на все площадки праздника свободный.' }]

/** Частые вопросы программы: вопрос и ответ — одна запись на оба места. */
export const programFaq: ProgramFaqItem[] = [
  {
    question: FEST_CANCELLED
      ? `Состоится ли праздник ${FEST_DATE_SHORT}?`
      : `Когда проходит Ярмарка Казанская в ${FEST_DATE_YEAR} году?`,
    answer: FEST_CANCELLED
      ? [{ text: `${FEST_CANCEL_LEAD} ${FEST_CANCEL_NOTE}` }]
      : [
          {
            text: `В ${FEST_DATE_WEEKDAY.acc} ${FEST_DATE_SHORT_YEAR} в Малмыже. Праздник начинается в 9 утра и длится до утра воскресенья.`,
          },
        ],
  },
  {
    question: 'Платный ли вход на праздник?',
    answer: ENTRY_PRICE_ANSWER,
  },
  {
    question: 'Можно ли проехать в центр Малмыжа в день праздника?',
    answer: [
      {
        text: 'Центр города в день праздника перекрыт для автотранспорта — планируйте дорогу и парковку заранее.',
      },
    ],
  },
  {
    question: 'Как принять участие в карнавале или торговле?',
    answer: [
      { text: 'Через оргкомитет: карнавал и ремесленники — ' },
      { phone: ORG_PHONE_CARNIVAL },
      { text: ', торговля — ' },
      { phone: ORG_PHONE_TRADE },
      { text: '.' },
    ],
  },
]

/** FAQ /program — ответы дублируют видимый контент страницы (требование Google). */
export const programFaqJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: programFaq.map((item) => ({
    '@type': 'Question',
    name: item.question,
    acceptedAnswer: {
      '@type': 'Answer',
      text: programFaqAnswerText(item),
    },
  })),
}
