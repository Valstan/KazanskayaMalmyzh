import type { MetadataRoute } from 'next'
import { getPayload, type Payload } from 'payload'

import config from '@payload-config'
import { errorReason } from '../lib/errors'
import { entryForPath, type SitemapDates } from '../lib/sitemap'
import { collectFreshness, type SitemapReader } from '../lib/sitemapDates'
import { SITE_URL } from '../lib/site'
import { yearsWithPage } from '../lib/years'

// Даты берутся из живой БД — значит, роут обязан быть динамическим, иначе
// Next запечёт sitemap один раз при сборке (против пустой сборочной БД —
// класс G203) и будет отдавать окаменелость. Часового окна свежести достаточно:
// афиша меняется не чаще, а каждый хит краулера в БД не ходит.
export const revalidate = 3600

/**
 * Минимум от payload для владельца дат свежести.
 *
 * ⚠️ Адаптер — потому что `payload.find` перегружен, а правилу нужны ровно
 * четыре поля. Владелец правила — `lib/sitemapDates.ts`; роут только отдаёт
 * ему «как читать» и получает даты.
 */
const readerOf = (payload: Payload): SitemapReader => ({
  find: (args) =>
    payload.find(args) as unknown as Promise<{ docs: { updatedAt?: unknown }[] }>,
  findGlobal: (args) =>
    payload.findGlobal(args) as unknown as Promise<{ updatedAt?: unknown } | null>,
})

/**
 * Даты для sitemap — с одной обоймой на всю БД.
 *
 * ⚠️ Раньше `getPayload` стоял ВНЕ try/catch: в dev он тянет автосинхронизацию
 * схемы, то есть падает вместе с базой, — и при недоступной базе весь роут
 * отдавал 500. Для краулера это «сайт сломан», а для страниц того же сайта
 * (все остальные публичные страницы ловят отказ и отдают заглушку) — просто
 * пустая база. Теперь дата — просто отсутствует, а карта сайта остаётся
 * живой: lastmod молчит, но и не врёт.
 *
 * ⚠️ Правило разбора даты — в общем месте (`lib/datetime.ts` → `parseDateMs`),
 * а владелец «что и как читается» — `lib/sitemapDates.ts`. Раньше и то и
 * другое жило здесь, в роуте, и даты разбирались мимо общего правила.
 */
const collectDates = async (): Promise<SitemapDates> => {
  try {
    const payload = await getPayload({ config })
    return await collectFreshness(readerOf(payload))
  } catch (error) {
    console.warn('[sitemap] база недоступна — карта сайта без дат:', errorReason(error))
    return { events: null, posts: null, map: null, gallery: null }
  }
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // Один getPayload на роут: параллельная инициализация Payload из двух
  // мест — гонка, после которой оба вызова лежат (наблюдали пустые даты
  // при Promise.all двух инициализаций 08.10).
  const dates = await collectDates()
  const paths = [
    '/',
    '/program',
    '/history',
    '/years',
    '/map',
    '/gallery',
    '/news',
    '/istochniki-foto',
    '/privacy',
    ...yearsWithPage().map((y) => `/years/${y}`),
  ]
  return paths.map((path) => {
    const entry = entryForPath(path, dates)
    return {
      url: `${SITE_URL}${path}`,
      ...(entry.lastModified ? { lastModified: entry.lastModified } : {}),
      changeFrequency: entry.changeFrequency,
      priority: entry.priority,
    }
  })
}
