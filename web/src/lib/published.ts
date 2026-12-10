import { getPayload } from 'payload'

// Конфиг — относительным путём, а не алиасом `@payload-config`: алиаса не было
// vitest-конфиге, и модуль с таким импортом нельзя проверить без БД.
// Алиас в vitest-конфиге появился в раунде промта КАРМАНА #887 (проверка
// API-роутов), но относительный путь работает и сейчас — менять его незачем.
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

import { errorReason } from './errors'
import { publishedWhere } from './publishedWhere'

// Коллекции, у которых есть `_status` (то есть включены черновики). У остальных
// (_status нет) published-отбор неприменим, и они сюда не попадают.
export type DraftedCollection = 'events' | 'gallery' | 'pages' | 'posts'

/**
 * Правило «опубликован — значит `_status = published`» — живёт в отдельном
 * листе (`lib/publishedWhere.ts`), потому что оно нужно ещё и правилу доступа,
 * и `sitemap.ts`, а этот модуль тянет `payload.config` (через него — круг
 * импорта с правилами доступа).
 *
 * ⚠️ БЕЗ ПРОХОДА ЧЕРЕЗ `lib/published.ts` (промт КАРМАНА #1145). Модуль ещё и
 * переэкспортировал правило (`PUBLISHED_WHERE`, `publishedWhere`) из
 * `lib/publishedWhere.ts` — то есть у одного правила было ДВА пути импорта, и
 * правка правила могла разъехаться по ним. Теперь потребители берут правило
 * прямо из `lib/publishedWhere.ts`, а этот модуль — читает по нему.
 */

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
  // ⚠️ ПРЕДЕЛ — ПО «ЗАДАН ЛИ», А НЕ ПО ИСТИННОСТИ (промт КАРМАНА #0, замер
  // 10.12). Проверка `limit ? …` отбрасывала НОЛЬ: а ноль — это заданный предел
  // («покажи ноль записей»), то есть ровно то, о чём просил вызывающий.
  //
  // Замерено на живом коде до правки: `readPublished(reader, { limit: 0 })`
  // уходил в базу БЕЗ ключа `limit` вообще, и Payload подставлял свой предел по
  // умолчанию (`payload/dist/collections/config/defaults.js` → `defaultLimit:
  // 10`) — то есть публичная страница, попросившая «ноль записей», получала
  // ДЕСЯТЬ. Соседний `depth` проверяется на `!== undefined` — то есть внутри
  // одного литерала два предела проверялись ПО-РАЗНОМУ, и одно из них на
  // ноле вело себя не так, как обещает.
  //
  // Поведение нынешних вызовов не меняется: предел либо задан (в том числе
  // нулём), либо не задан вовсе — тогда ключа в запросе нет, как и было.
  try {
    const res = await reader.find({
      collection,
      where: publishedWhere(where),
      ...(sort ? { sort } : {}),
      ...(limit !== undefined ? { limit } : {}),
      ...(depth !== undefined ? { depth } : {}),
    })
    return res.docs as DataFromCollectionSlug<TSlug>[]
  } catch (error) {
    console.warn(`[published] ${collection}: опубликованное не прочитано —`, errorReason(error))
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
    console.warn(`[published] ${query.collection}: база недоступна —`, errorReason(error))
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
    console.warn(`[published] глобал ${slug} не прочитан —`, errorReason(error))
    return null
  }
}
