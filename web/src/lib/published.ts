import { getPayload } from 'payload'

// Конфиг — относительным путём, а не алиасом `@payload-config`: алиаса нет в
// vitest-конфиге, и модуль с таким импортом нельзя проверить без БД.
import config from '../payload.config'

// Чтение опубликованных документов для публичных страниц: /program, /map,
// /gallery. Один путь на все страницы вместо копии в каждой.
//
// ⚠️ ПОЧЕМУ ОТДЕЛЬНЫЙ МОДУЛЬ (разбор #480): правило «опубликован — значит
// `_status = published`» было продублировано в трёх страницах (свои limit и
// sort), и во всех трёх `catch {}` ПРОГЛАТЫВАЛ отказ молча. Упавшая база
// выглядела как «расписания нет»: страница отдавала заглушку и не говорила,
// что база лежит. В ленте новостей тот же отказ уже научились показывать
// (`lib/posts.ts`, `console.warn`) — здесь так же.
//
// Правило доступа коллекций (`authenticatedOrPublished`) тут не работает:
// локальный API по умолчанию идёт с `overrideAccess: true`, поэтому published
// отбирает именно `where` ниже. Условие одинаковое во всех коллекциях с
// черновиками — значит, и меняться должно в одном месте.

import type { DataFromCollectionSlug, DataFromGlobalSlug, GlobalSlug, Where } from 'payload'

// Коллекции, у которых есть `_status` (то есть включены черновики). У остальных
// (_status нет) published-отбор неприменим, и они сюда не попадают.
export type DraftedCollection = 'events' | 'gallery' | 'pages' | 'posts'

/** Правило «опубликован — значит `_status = published`». */
export const PUBLISHED_WHERE: Where = { _status: { equals: 'published' } }

/**
 * Отбор публичных страниц: правило published ПЛЮС свой отбор.
 *
 * ⚠️ Раньше было `where: where ?? PUBLISHED_WHERE` — то есть СВОЙ отбор
 * ЗАМЕЩАЛ правило published. Написанное в комментарии «для случая „published И
 * ещё что-то“» не совпадало с тем, что делал код: вызывающий, который отбор
 * приносил, должен был сам дописать `_status` руками. И дописывал — в
 * `lib/posts.ts` (`findPostBySlug`) правило published было написано ВТОРЫМ
 * текстом, в двух местах одного репозитория. Правило, написанное дважды,
 * разъезжается при первой же правке — а здесь это отбор публикации, то есть
 * граница «что видит посетитель».
 *
 * Теперь правило одно (`PUBLISHED_WHERE`), а свой отбор ДОБАВЛЯЕТСЯ к нему.
 * Поведение не меняется: у единственного вызывающего с отбором (`findPostBySlug`)
 * условие `_status` было и раньше — теперь оно берётся из правила, а не из
 * второго текста.
 */
export const publishedWhere = (where?: Where): Where =>
  where ? { and: [PUBLISHED_WHERE, where] } : PUBLISHED_WHERE

export type PublishedQuery<TSlug extends DraftedCollection> = {
  collection: TSlug
  /** Свой отбор — для случая «published И ещё что-то» (например, слаг). */
  where?: Where
  sort?: string | string[]
  limit?: number
  /** Глубина populating: `1` — развернуть связи (обложка, галерея). */
  depth?: number
}

// Минимум от payload, который нужен читателю: так логику можно проверить
// без БД (как `PostFinder` в `lib/ingest.ts`).
export type PublishedReader = {
  find: (args: {
    collection: DraftedCollection
    where: Where
    sort?: string | string[]
    limit?: number
    depth?: number
  }) => Promise<{ docs: unknown[] }>
}

const reason = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/**
 * Опубликованные документы коллекции.
 *
 * Отказ не бросается наружу: на пустой базе (сборка в CI) страница должна
 * отдать заглушку, а не 500. Но отказ ВИДЕН в журнале — молчание было тем
 * самым «ошибка, которую глотают молча».
 */
export const readPublished = async <TSlug extends DraftedCollection>(
  reader: PublishedReader,
  { collection, where, sort, limit, depth }: PublishedQuery<TSlug>,
): Promise<DataFromCollectionSlug<TSlug>[]> => {
  try {
    const res = await reader.find({
      collection,
      where: publishedWhere(where),
      ...(sort ? { sort } : {}),
      ...(limit ? { limit } : {}),
      ...(depth !== undefined ? { depth } : {}),
    })
    return res.docs as DataFromCollectionSlug<TSlug>[]
  } catch (error) {
    console.warn(`[published] ${collection}: опубликованное не прочитано —`, reason(error))
    return []
  }
}

/**
 * То же для страниц: поднимает payload и читает published.
 *
 * `getPayload` — внутри try: в dev он тянет автосинхронизацию схемы, то есть
 * падает вместе с базой, и страница без этого не отдала бы заглушку, а
 * упала бы с 500.
 */
export const findPublished = async <TSlug extends DraftedCollection>(
  query: PublishedQuery<TSlug>,
): Promise<DataFromCollectionSlug<TSlug>[]> => {
  try {
    const payload = await getPayload({ config })
    return await readPublished(payload, query)
  } catch (error) {
    console.warn(`[published] ${query.collection}: база недоступна —`, reason(error))
    return []
  }
}

/**
 * Опубликованная афиша — для /program и /map.
 *
 * ⚠️ БЫЛО: запрос (`collection: 'events'`, `sort: 'startDate'`, `limit: 100`) был
 * написан в обеих страницах своей строкой. Правка одной (другой предел, другая
 * сортировка) оставляла вторую старой — и карта показывала не всю афишу, а
 * программа — всю. Теперь чтение афиши — одно место, а сторож
 * (`published.test.ts`) не даёт страницам вернуться к своему запросу.
 */
export const findPublishedEvents = async (): Promise<DataFromCollectionSlug<'events'>[]> =>
  findPublished<'events'>({ collection: 'events', sort: 'startDate', limit: 100 })

/**
 * Глобал публичной страницы — тем же путём, что и коллекция: отказ виден,
 * страница живёт дальше.
 *
 * Отдельной функцией, а не общим «прочитай всё»-хелпером: у глобала нет
 * `_status`, и смешивать два разных правила в одной функции — значит
 * размазать их снова.
 */
export const findGlobal = async <TSlug extends GlobalSlug>(slug: TSlug): Promise<DataFromGlobalSlug<TSlug> | null> => {
  try {
    const payload = await getPayload({ config })
    return (await payload.findGlobal({ slug })) as DataFromGlobalSlug<TSlug> | null
  } catch (error) {
    console.warn(`[published] глобал ${slug} не прочитан —`, reason(error))
    return null
  }
}
