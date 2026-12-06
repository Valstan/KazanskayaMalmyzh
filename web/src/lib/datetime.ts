// Даты и время проекта — в одном месте.
//
// ⚠️ БЫЛО: «время по Москве» было написано дважды —
// `Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow' })`
// — в `lib/venues.ts` (карта) и в `_components/ProgramLive.tsx` (программа), с
// одними и теми же опциями. Разбор даты (`new Date(...)` + проверка на NaN) —
// тоже в двух местах, а вывод интервала «09:00–15:00» — в двух других.
//
// Правило «часы праздника — московские» должно быть одно: правка одной копии
// оставляла вторую старой, а карта и программа показывали разное время. Теперь
// правило одно, и оно покрыто тестом (`datetime.test.ts`).

/** Часовой пояс праздника: московское время. */
export const FEST_TIMEZONE = 'Europe/Moscow'

const timeFormat = new Intl.DateTimeFormat('ru-RU', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: FEST_TIMEZONE,
})

const dateFormat = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: FEST_TIMEZONE,
})

/** Время по Москве: «09:00». */
export const formatMoscowTime = (date: Date): string => timeFormat.format(date)

/** Дата по Москве: «25 июля 2026». */
export const formatMoscowDate = (date: Date): string => dateFormat.format(date)

/**
 * Разбор даты в миллисекунды; неразбираемое — `null`.
 *
 * Раньше разбор был написан дважды: в `lib/venues.ts` (`new Date(...)` плюс
 * `Number.isNaN(...)`) и в `ProgramLive.tsx` (собственный `parse`). Правило одно:
 * пустое и неразбираемое — это отсутствие даты, а не «нулевое время».
 */
export const parseDateMs = (value: string | null | undefined): number | null => {
  if (!value) return null
  const ms = new Date(value).getTime()
  return Number.isNaN(ms) ? null : ms
}

/**
 * Дата пригодна — настоящая, а не «некорректная дата».
 *
 * ⚠️ ПОЧЕМУ ОТДЕЛЬНО (промт КАРМАНА #1411). `new Date('мусор')` — это ОБЪЕКТ
 * `Date`, у которого `getTime()` отдаёт `NaN`. То есть он проходит проверку
 * `instanceof Date` и при этом не означает ни одного момента времени:
 *
 *   • `toISOString()` на нём бросает `RangeError: Invalid time value`;
 *   • сравнение дат через `getTime()` даёт `NaN`, а `NaN >= NaN` — это `false`,
 *     то есть «некорректная дата» МОЛЧА проигрывает настоящей.
 *
 * То есть «некорректная дата» — это не «чуть-чуть не та дата», а значение,
 * которое ломает и вывод, и сравнение. Правило «даты из базы» — одно на
 * проект, и негодная дата — это ЕЕ ОТСУТСТВИЕ, а не «некорректная дата».
 */
export const isValidDate = (value: unknown): value is Date =>
  value instanceof Date && !Number.isNaN(value.getTime())

/**
 * Интервал по Москве: «09:00» или «09:00–15:00».
 *
 * Знак — короткое тире (U+2013), как в афише оргкомитета: «09:00–15:00».
 */
export const formatTimeRange = (startMs: number, endMs: number | null): string =>
  endMs === null
    ? formatMoscowTime(new Date(startMs))
    : `${formatMoscowTime(new Date(startMs))}–${formatMoscowTime(new Date(endMs))}`

/**
 * Окончание события — только если конец ПОЗЖЕ начала.
 *
 * ⚠️ ПОЧЕМУ ПРАВИЛО (замер 03.12, промт КАРМАНА #935). В админке поле
 * `endDate` не проверяется против `startDate` (в `collections/Events.ts` у него
 * нет `validate`), и редактор может сохранить конец раньше начала. Тогда
 * интервал печатался как «11:00–10:00» — на программе и на карте, — а в
 * JSON-LD у события оказывался `endDate` раньше `startDate` (такую разметку
 * поисковик не считает корректной).
 *
 * Правило ОДНО на три места (программа, карта, разметка): конец раньше
 * начала — это не окончание, а его отсутствие. Событие показывается как
 * точечное («11:00»), и в разметке у него остаётся только `startDate`.
 *
 * Для корректных данных (конец позже начала) вывод прежний — побайтно.
 */
export const eventEndMs = (startMs: number | null, endMs: number | null): number | null => {
  if (startMs === null || endMs === null) return null
  return endMs < startMs ? null : endMs
}

/**
 * Существует ли такая календарная дата.
 *
 * ⚠️ ПОЧЕМУ ПРОВЕРКА ПО КОМПОНЕНТАМ (замер 03.12, промт КАРМАНА #935).
 * JavaScript разбирает «2026-02-30» без ошибки — и молча пересчитывает её на
 * 2 марта (замер: `new Date('2026-02-30')` → `2026-03-02T00:00:00.000Z`).
 * То есть несуществующая дата проходила проверку «разбирается как дата» и
 * уезжала в базу СДВИНУТОЙ, а конвейер получал 201 без единого предупреждения.
 *
 * Проверка — round-trip по компонентам: дата собирается из года, месяца и дня
 * и разбирается обратно; если разбор дал другой день, такой даты не бывает.
 * Полдень вместо полуночи — чтобы результат не зависел от часового пояса
 * машины.
 *
 * ⚠️ ПОЧЕМУ ОДНА ПРОВЕРКА НА ПРОЕКТ (промт КАРМАНА #979). Проверка календаря
 * была написана ДВАЖДЫ: в `lib/site.ts` → `parseFestDate` (дата праздника) и в
 * `lib/ingest.ts` → `calendarDateExists` (дата из тела запроса). Расхождение
 * между двумя копиями молчаливое: правило есть, а какая из двух сработает —
 * зависит от того, чей файл правили первым. Теперь правило одно.
 */
export const calendarDateExists = (year: number, month: number, day: number): boolean => {
  const pad2 = (n: number): string => String(n).padStart(2, '0')
  const probe = new Date(`${String(year).padStart(4, '0')}-${pad2(month)}-${pad2(day)}T12:00:00Z`)
  if (Number.isNaN(probe.getTime())) return false
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() + 1 === month &&
    probe.getUTCDate() === day
  )
}

/** Интервал события: начало, окончание и строка для показа. */
export type EventInterval = {
  /** Начало, ms since epoch */
  start: number
  /** Окончание, ms since epoch; null — окончания нет (точечное событие) */
  end: number | null
  /** Строка для показа: «09:00» или «09:00–15:00» */
  time: string
}

/**
 * Интервал события — ОДНО правило на программу, карту и разметку.
 *
 * ⚠️ ЗАЧЕМ (промт КАРМАНА #979, замер 03.12). Правило «конец позже начала»
 * (`eventEndMs` выше) было применено к трём местам, но НЕ ОДИНАково:
 *
 *   • карта (`lib/venues.ts` → `groupByVenue`) — правило применено;
 *   • разметка (`lib/seo.ts` → `festivalJsonLd`) — правило применено;
 *   • программа (`_components/ProgramLive.tsx`) — правило применено только к
 *     СТАТУСУ («идёт сейчас»), а ВИДИМЫЙ интервал печатался сырым `endDate`.
 *
 * Замерено на собственном коде (рендер программы, `ProgramLive.test.ts`):
 * событие с началом 11:00 и концом 10:00 печаталось на /program как
 * «11:00–10:00» — то есть дефект, который раунд #935 объявил закрытым, живёт
 * там, где человек его читает. Правило применялось к трём местам, а вывод
 * считался в четырёх.
 *
 * Теперь интервал — одна функция: и «конец раньше начала», и строка «09:00»
 * берутся из неё, а сторож (`datetime.test.ts`) не даёт собрать интервал в
 * другом месте.
 *
 * Для корректных данных (начало и конец разбираются, конец позже начала) вывод
 * побайтно прежний.
 */
export const eventInterval = (
  startDate: string | null | undefined,
  endDate: string | null | undefined,
): EventInterval | null => {
  const start = parseDateMs(startDate)
  if (start === null) return null
  const end = eventEndMs(start, parseDateMs(endDate))
  return { start, end, time: formatTimeRange(start, end) }
}
