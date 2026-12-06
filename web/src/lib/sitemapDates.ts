import type { Where } from 'payload'

import { parseDateMs } from './datetime'
import { errorReason } from './errors'
import { publishedWhere } from './publishedWhere'
import type { SitemapDates } from './sitemap'

// ── Дата свежести страницы (lastmod карты сайта) — ОДИН источник ────────────
//
// ⚠️ БЫЛО: даты свежести карта сайта читала СВОИМ кодом, мимо общего правила
// разбора даты (`lib/datetime.ts` → `parseDateMs`). А правило разбора даты в
// проекте одно и строгое: «пустое и неразбираемое — это ОТСУТСТВИЕ даты, а не
// „нулевое время“» (промт КАРМАНА #979). В карте сайта оно обходилось:
//
//   const updatedAt = res.docs[0]?.updatedAt
//   return typeof updatedAt === 'string' ? new Date(updatedAt) : null
//
// `new Date('мусор')` — это ОБЪЕКТ `Date`, у которого `getTime()` → `NaN`.
// То есть контракт «`Date | null`» был нарушен: вместо `null` (даты нет)
// возвращался объект, который проходит `instanceof Date`, но не означает ни
// одного момента времени. Дальше — две поломки, обе МОЛЧАЛИВЫЕ:
//
//   • `lastmod` уходил в карту сайта как «некорректная дата», а Next при
//     сериализации зовёт `toISOString()` (next 16.4.5,
//     `dist/build/webpack/loaders/metadata/resolve-route-data.js:153`) —
//     на «некорректной дате» это бросает `RangeError: Invalid time value`,
//     то есть `/sitemap.xml` отдавал 500;
//   • `latestOf` сравнивал даты через `getTime()`, а `NaN >= NaN` — это
//     `false`: «некорректная дата» ПРОИГРЫВАЛА настоящей, и карта отдавала
//     дату другого раздела вместо «даты нет».
//
// ⚠️ ПОЧЕМУ ОТДЕЛЬНЫЙ МОДУЛЬ. Разбор даты свежести — правило, и оно должно
// быть в одном месте: `lib/datetime.ts` → `parseDateMs` (владелец разбора),
// а этот модуль — владелец ЧТО и КАК читается (какая коллекция, какой отбор,
// какая сортировка, глобал карты). Раньше всё это — вместе с разбором — жило
// прямо в роуте `app/sitemap.ts`, а роут нечем было проверить: читать его
// правило приходилось, глядя в файл.
//
// Модуль — лист по рантайму: из Payload тут только ТИП (`Where`), как в
// `lib/publishedWhere.ts` (иначе возник бы круг импорта: роут → модуль →
// конфиг Payload → коллекции → хуки → роут).

/** Коллекции, у которых lastmod берётся из опубликованных записей. */
export type SitemapCollection = 'events' | 'posts' | 'gallery'

/**
 * Минимум от payload, который нужен этому модулю: так правило проверяется
 * тестом без БД (как `SubscriberFinder` в `lib/notify.ts`).
 */
export type SitemapReader = {
  find: (args: {
    collection: SitemapCollection
    where: Where
    sort: string
    limit: number
    depth: number
    overrideAccess: true
  }) => Promise<{ docs: { updatedAt?: unknown }[] }>
  findGlobal: (args: { slug: 'festival-map' }) => Promise<{ updatedAt?: unknown } | null>
}

/**
 * Дата свежести из `updatedAt` — ПО ОБЩЕМУ ПРАВИЛУ РАЗБОРА ДАТЫ.
 *
 * ⚠️ Ключевая строка модуля. Разбор — `lib/datetime.ts` → `parseDateMs`
 * («пустое и неразбираемое — отсутствие даты»), а не `new Date(...)`: второе
 * вернёт «некорректную дату» вместо отсутствия даты (см. объяснение выше).
 *
 * Поведение для настоящей даты прежнее, побайтно: то же самое время.
 */
export const dateFromUpdatedAt = (raw: unknown): Date | null => {
  if (typeof raw !== 'string') return null
  const ms = parseDateMs(raw)
  return ms === null ? null : new Date(ms)
}

/**
 * Max `updatedAt` опубликованной коллекции.
 *
 * Отбор — по общему правилу published (`lib/publishedWhere.ts`), то есть
 * свежесть меряется по тому, что видит посетитель, а не по черновикам.
 *
 * Отказ БД — не поломка карты сайта: дата просто отсутствует (null), а
 * причина видна в журнале. Молчание было бы тем самым «ошибка, которую
 * глотают молча»: по карте сайта нельзя было бы понять, что база лежит.
 */
export const maxUpdatedAt = async (
  reader: SitemapReader,
  collection: SitemapCollection,
): Promise<Date | null> => {
  try {
    const res = await reader.find({
      collection,
      where: publishedWhere(),
      sort: '-updatedAt',
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    return dateFromUpdatedAt(res.docs[0]?.updatedAt)
  } catch (error) {
    console.warn('[sitemap] maxUpdatedAt failed:', errorReason(error))
    return null
  }
}

/**
 * `updatedAt` глобала карты.
 *
 * /map — единственная страница, которая берёт ДВА источника: афишу (площадки)
 * и глобал `festival-map` (план территории, объекты, вступление). Глобал — своя
 * сущность со своим хуком ревалидации, и правка карты в админке не трогает
 * события: lastmod страницы обязан видеть и его.
 */
export const mapUpdatedAt = async (reader: SitemapReader): Promise<Date | null> => {
  try {
    const global = await reader.findGlobal({ slug: 'festival-map' })
    return dateFromUpdatedAt(global?.updatedAt)
  } catch (error) {
    console.warn('[sitemap] глобал карты не прочитан:', errorReason(error))
    return null
  }
}

/**
 * Даты свежести — с одной обоймой на всю БД.
 *
 * Раньше обойма жила в роуте `app/sitemap.ts`, а правило разбора — рядом с
 * ней, мимо `lib/datetime.ts`. Теперь и «что читается», и «как разбирается» —
 * в одном месте, а роут только собирает из этого адреса.
 */
export const collectFreshness = async (reader: SitemapReader): Promise<SitemapDates> => {
  const [events, posts, map, gallery] = await Promise.all([
    maxUpdatedAt(reader, 'events'),
    maxUpdatedAt(reader, 'posts'),
    mapUpdatedAt(reader),
    // /gallery читает альбомы из базы — без этой даты правка альбома меняла
    // страницу, а lastmod молчал (промт КАРМАНА #1036; та же болезнь, что
    // чинили для карты в #832).
    maxUpdatedAt(reader, 'gallery'),
  ])
  return { events, posts, map, gallery }
}
