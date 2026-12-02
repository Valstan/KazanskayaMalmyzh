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
 * Интервал по Москве: «09:00» или «09:00–15:00».
 *
 * Знак — короткое тире (U+2013), как в афише оргкомитета: «09:00–15:00».
 */
export const formatTimeRange = (startMs: number, endMs: number | null): string =>
  endMs === null
    ? formatMoscowTime(new Date(startMs))
    : `${formatMoscowTime(new Date(startMs))}–${formatMoscowTime(new Date(endMs))}`
