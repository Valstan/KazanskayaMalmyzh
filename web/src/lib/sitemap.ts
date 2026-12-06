// Чистое правило записей sitemap (вскрытие 08.10, пачка «потом»): lastmod —
// только там, где есть честный сигнал свежести (max updatedAt из БД).
// Для страниц на коде сигнала нет — поле опускаем, а не врём «сейчас»:
// краулер отсутствие lastmod переживает спокойно, а ложь про «всё изменилось
// только что» учит его нам не верить.

import { isValidDate } from './datetime'

export type SitemapDates = {
  /** max updatedAt опубликованных событий (для /program) */
  events: Date | null
  /** max updatedAt опубликованных новостей (для /news) */
  posts: Date | null
  /**
   * updatedAt глобала карты (`festival-map`) — для /map.
   *
   * ⚠️ /map берёт ДВА источника: афишу (площадки) и глобал (план, объекты,
   * вступление). Раньше lastmod карты брался только от событий, то есть
   * правка глобала — а это отдельная сущность со своим хуком ревалидации —
   * в дате карты не была видна: страница менялась, а lastmod молчал.
   */
  map: Date | null
  /**
   * max updatedAt опубликованных альбомов галереи — для /gallery.
   *
   * ⚠️ Та же болезнь, что была с картой (промт КАРМАНА #1036): /gallery читает
   * коллекцию `gallery` из базы, а дата в карте сайта молчала — правка альбома
   * меняла страницу, а lastmod об этом не знал. Страница на коде (а не в базе)
   * даты не получает: там сигнала свежести нет, и врать «сейчас» нельзя.
   */
  gallery: Date | null
}

/**
 * Позднейшая из двух дат (null — даты нет).
 *
 * ⚠️ НЕГОДНАЯ ДАТА — ЭТО ЕЕ ОТСУТСТВИЕ (промт КАРМАНА #1411). Раньше правило
 * сравнивало даты через `getTime()`, а у «некорректной даты» (`new Date('мусор')`
 * — объект `Date`, у которого `getTime()` → `NaN`) сравнение `NaN >= NaN` даёт
 * `false`. То есть такая дата МОЛЧА ПРОИГРЫВАЛА настоящей: карта сайта отдавала
 * дату другого раздела вместо «даты нет» — то есть краулер получал неверный
 * `lastmod`, и отличать это от «даты не было» было нельзя.
 *
 * Теперь негодная дата — это отсутствие даты (общее правило —
 * `lib/datetime.ts` → `isValidDate`). Для настоящих дат вывод прежний,
 * побайтно.
 */
export const latestOf = (a: Date | null, b: Date | null): Date | null => {
  const left = isValidDate(a) ? a : null
  const right = isValidDate(b) ? b : null
  if (!left) return right
  if (!right) return left
  return left.getTime() >= right.getTime() ? left : right
}

export type SitemapEntry = {
  path: string
  lastModified?: Date
  changeFrequency: 'daily' | 'weekly'
  priority: number
}

/** Одна запись по пути и датам из БД. Чистая — тестируется без базы. */
export const entryForPath = (path: string, dates: SitemapDates): SitemapEntry => {
  const changeFrequency: 'daily' | 'weekly' = path === '/' || path === '/program' ? 'daily' : 'weekly'
  const base: SitemapEntry = {
    path,
    changeFrequency,
    priority: path === '/' ? 1 : 0.7,
  }
  if (path === '/program') {
    return dates.events ? { ...base, lastModified: dates.events } : base
  }
  if (path === '/map') {
    const last = latestOf(dates.events, dates.map)
    return last ? { ...base, lastModified: last } : base
  }
  if (path === '/news') {
    return dates.posts ? { ...base, lastModified: dates.posts } : base
  }
  if (path === '/gallery') {
    return dates.gallery ? { ...base, lastModified: dates.gallery } : base
  }
  return base
}
