import type { MetadataRoute } from 'next'
import { getPayload, type Payload } from 'payload'

import config from '@payload-config'
import { publishedWhere } from '../lib/publishedWhere'
import { entryForPath, type SitemapDates } from '../lib/sitemap'
import { SITE_URL } from '../lib/site'
import { yearsWithPage } from '../lib/years'

// Даты берутся из живой БД — значит, роут обязан быть динамическим, иначе
// Next запечёт sitemap один раз при сборке (против пустой сборочной БД —
// класс G203) и будет отдавать окаменелость. Часового окна свежести достаточно:
// афиша меняется не чаще, а каждый хит краулера в БД не ходит.
export const revalidate = 3600

const reason = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** max updatedAt опубликованной коллекции. БД недоступна — null, а не ложь. */
const maxUpdatedAt = async (
  payload: Payload,
  collection: 'events' | 'posts' | 'gallery',
): Promise<Date | null> => {
  try {
    const res = await payload.find({
      collection,
      // Правило published — из общего места (`lib/publishedWhere.ts`), а не
      // вторым текстом здесь: sitemap и страницы должны считать «опубликованное»
      // одинаково (разбор #832).
      where: publishedWhere(),
      sort: '-updatedAt',
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    const updatedAt = res.docs[0]?.updatedAt
    return typeof updatedAt === 'string' ? new Date(updatedAt) : null
  } catch (error) {
    // Молчать здесь — ровно класс «403 без тела»: отказ неотличим от «данных
    // нет». Путь редкий (только когда БД недоступна), в журнале — одна строка.
    console.warn('[sitemap] maxUpdatedAt failed:', reason(error))
    return null
  }
}

/**
 * updatedAt глобала карты.
 *
 * /map — единственная страница, которая берёт ДВА источника: афишу (площадки)
 * и глобал `festival-map` (план территории, объекты, вступление). Глобал — своя
 * сущность со своим хуком ревалидации, и правка карты в админке не трогает
 * события: lastmod страницы обязан видеть и его.
 */
const mapUpdatedAt = async (payload: Payload): Promise<Date | null> => {
  try {
    const global = await payload.findGlobal({ slug: 'festival-map' })
    const updatedAt = (global as { updatedAt?: unknown } | null)?.updatedAt
    return typeof updatedAt === 'string' ? new Date(updatedAt) : null
  } catch (error) {
    console.warn('[sitemap] глобал карты не прочитан:', reason(error))
    return null
  }
}

/**
 * Даты для sitemap — с одной обоймой на всю БД.
 *
 * ⚠️ Раньше `getPayload` стоял ВНЕ try/catch: в dev он тянет автосинхронизацию
 * схемы, то есть падает вместе с базой, — и при недоступной базе весь роут
 * отдавал 500. Для краулера это «сайт сломан», а для страниц того же сайта
 * (все остальные публичные страницы ловят отказ и отдают заглушку) — просто
 * пустая база. Теперь дата — просто отсутствует, а карта сайта остаётся
 * живой: lastmod молчит, но и не врёт.
 */
const collectDates = async (): Promise<SitemapDates> => {
  try {
    const payload = await getPayload({ config })
    const [events, posts, map, gallery] = await Promise.all([
      maxUpdatedAt(payload, 'events'),
      maxUpdatedAt(payload, 'posts'),
      mapUpdatedAt(payload),
      // /gallery читает альбомы из базы — без этой даты правка альбома меняла
      // страницу, а lastmod молчал (промт КАРМАНА #1036; та же болезнь, что
      // чинили для карты в #832).
      maxUpdatedAt(payload, 'gallery'),
    ])
    return { events, posts, map, gallery }
  } catch (error) {
    console.warn('[sitemap] база недоступна — карта сайта без дат:', reason(error))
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
