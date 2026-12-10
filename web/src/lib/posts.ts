import type { Media, Post } from '../payload-types'

import { findPublished } from './published'
import { inlineMediaIds, safeHref } from './RichText'
import { postAddress, postIdFromAddress } from './postAddress'
import { PUBLISHED_AT_FIELD } from '../fields/publishedAt'
import { POST_SOURCE_URL_FIELD, postSourceUrlOf, type PostSourceFields } from '../fields/postSource'

// Доступ к новостям для страниц /news и главной. Читает только опубликованное;
// на пустой БД (CI, dev без базы) возвращает пусто, а не падает — страницы
// рендерят заглушку (G203: страницы с данными — force-dynamic).
//
// ⚠️ ЧТЕНИЕ ОПУБЛИКОВАННОГО — ОДНО МЕСТО (`lib/published.ts`). Раньше лента
// новостей и страница новости держали СВОЮ копию правила published и СВОЙ
// `catch {}`: то есть после того, как #480 собрал `/program`, `/map` и
// `/gallery` на одном хелпере, лента осталась второй реализацией того же
// правила — и отказ по базе в ней выглядел иначе, чем в остальных страницах.
// Теперь все публичные страницы читают published одним хелпером: правило,
// сортировка, предел и обработка отказа — в одном месте.

// Подписи рубрик — из общего источника (`lib/rubrics.ts`). Раньше список рубрик
// был написан здесь руками, а в селекте админки и в списке приёмника — ещё
// дважды; новая рубрика в админке молча оставалась без подписи в ленте
// (разбор #905).
//
// ⚠️ БЕЗ ПРОХОДА ЧЕРЕЗ `lib/posts.ts` (промт КАРМАНА #1145). Модуль ещё и
// переэкспортировал `RUBRIC_LABEL` из `lib/rubrics.ts` — то есть у подписи
// рубрики было ДВА пути импорта, и правило «рубрики — один источник» можно
// было обойти, не заметив. Теперь подпись берут прямо из `lib/rubrics.ts`, а
// `lib/posts.ts` про рубрики не знает вовсе.

export const POSTS_PER_PAGE = 20

export type PostCard = {
  id: number
  /**
   * Адрес материала — не обязательно слаг.
   *
   * ⚠️ ИМЯ — «АДРЕС», А НЕ «СЛАГ» (промт КАРМАНА #1279). Правило адреса одно
   * (`lib/postAddress.ts` → `postAddress`): слаг, а если его нет — id. То есть
   * у материста без слага здесь лежит id, и называть это «слагом» было бы
   * враньём: имя перестало бы значить то, что значит.
   */
  address: string
  title: string
  date: string | null
  rubric: string | null
  summary: string
  coverUrl: string | null
  /**
   * Ссылка на оригинал — имя берётся из владельца (`fields/postSource.ts`).
   *
   * ⚠️ Имя поля коллекции и имя свойства карточки — разные вещи, но здесь они
   * выведены из ОДНОЙ константы намеренно: карточка несёт ровно то, что лежит
   * в поле `source.sourceUrl`, и переименование поля должно ломать сборку
   * читателей, а не тихо оставлять карточку без ссылки (промт КАРМАНА #1239).
   */
  [POST_SOURCE_URL_FIELD]: string | null
}

const mediaUrl = (m: unknown): string | null =>
  m && typeof m === 'object' && typeof (m as Media).url === 'string' ? ((m as Media).url as string) : null

// Лид для ленты: summary, иначе первые фразы первого абзаца richText.
const excerpt = (post: Post): string => {
  if (post.summary?.trim()) return post.summary.trim()
  const root = (post.content as { root?: { children?: { type?: string; children?: { text?: string }[] }[] } } | null)
    ?.root
  const firstParagraph = root?.children?.find((n) => n.type === 'paragraph')
  const text = firstParagraph?.children?.map((c) => c.text ?? '').join('') ?? ''
  return text.length > 180 ? `${text.slice(0, 180).trimEnd()}…` : text
}

// Адрес материала и id из адреса — в общем месте (`lib/postAddress.ts`).
//
// ⚠️ ПОЧЕМУ УШЛИ ОТСЮДА (промт КАРМАНА #1279, замер 05.12). Правило «как
// адресоваться материалу» было написано **дважды** — здесь и в
// `hooks/revalidate.ts` (сброс кэша знал только про слаг), — и копии разошлись.
// Теперь владелец один (`lib/postAddress.ts`), и он **лист**: без импортов, иначе
// возник бы круг (коллекция → хук → конфиг Payload → коллекция).
//
// ⚠️ БЕЗ ВТОРОГО ПУТИ ИМПОРТА: правило **не переэкспортируется** отсюда (сторож
// `lib/postAddress.test.ts` это проверяет) — иначе у одного правила было бы два
// места, и правка одного оставляла второе старым. То же, что закрывали для
// рубрик в #1145.

/**
 * Фотографии материала для сетки на странице — БЕЗ обложки и БЕЗ снимков,
 * уже стоящих в тексте.
 *
 * ⚠️ ПОЧЕМУ (промт КАРМАНА #905, замер 02.12). Приёмник ВК кладёт в поле
 * `gallery` все переложенные фото, ПЕРВОЕ из которых — обложка
 * (`lib/ingest.ts` → `buildPostData`: `cover: mediaIds[0]`, `gallery: mediaIds`).
 * Страница материала показывала обложку отдельно (шапкой) и потом — всю
 * галерею целиком: то есть одна и та же фотография выходила на публичной
 * странице дважды.
 *
 * ⚠️ ПРО ТЕКСТ (промт КАРМАНА #1036, замер 03.12). Правило #905 перечисляло
 * только ШАПКУ — а приёмник ещё и раскладывает снимки МЕЖДУ АБЗАЦАМИ текста
 * (`buildContent`: «картинки не копятся в хвосте, а расставляются между
 * абзацами равномерно») и кладёт их в то же поле `gallery`. То есть снимок,
 * уже стоящий в тексте, попадал в сетку ВТОРЫМ разом.
 *
 * Замер (рендер страницы материала): 4 картинки на 3 фотографии — снимок из
 * текста и тот же снимок в сетке.
 *
 * Правило прежнее, только перечислено полностью: **в сетке — то, чего ещё
 * не было показано**. Ни одна фотография с публичной страницы не исчезает:
 * обложка остаётся обложкой, снимки из текста — в тексте, а сетка достаётся
 * тем, что в текст не попало (например, добавленное руками в админке).
 */
export const postGalleryPhotos = (post: {
  cover?: unknown
  gallery?: unknown
  content?: unknown
}): Media[] => {
  const gallery = Array.isArray(post.gallery)
    ? post.gallery.filter((m): m is Media => !!m && typeof m === 'object')
    : []
  // Обложка — развёрнутая (объект) или просто id (если связи не развернулись):
  // в обоих случаях это тот же самый снимок, и в сетке ему не место.
  const coverId =
    post.cover && typeof post.cover === 'object'
      ? (post.cover as Media).id
      : typeof post.cover === 'number'
        ? post.cover
        : undefined
  // Снимки, уже вставленные в текст, — второго раза в сетке им не место.
  const inText = new Set(inlineMediaIds(post.content))
  return gallery.filter((m) => {
    if (coverId !== undefined && m.id === coverId) return false
    return !inText.has(String(m.id))
  })
}

/**
 * Дата материала: своя (`date`), а без неё — дата публикации.
 *
 * ⚠️ Правило было написано дважды: в ленте (`toCard`) и на странице материала.
 * Расхождение выглядело бы как «в ленте одна дата, на странице другая» — а
 * это ровно тот случай, где правило, написанное дважды, разъезжается при
 * первой же правке (промт КАРМАНА #1036).
 *
 * ⚠️ Имя поля даты публикации — из общего модуля (`fields/publishedAt.ts`).
 * Обращение идёт по константе, а не по литералу: тип записи объявляет это
 * свойство, поэтому переименование поля ломает сборку, а не молча
 * разъезжается (промт КАРМАНА #1161).
 */
export const postDate = (post: {
  date?: string | null
  publishedAt?: string | null
}): string | null => post.date ?? post[PUBLISHED_AT_FIELD] ?? null

/**
 * Адрес ссылки «Источник» (публикация во ВКонтакте) — ПО ПРАВИЛУ БЕЗОПАСНОСТИ
 * URL ПЛАТФОРМЫ.
 *
 * ⚠️ ПОЧЕМУ ПРАВИЛО, А НЕ «СЫРОЕ ЗНАЧЕНИЕ» (промт КАРМАНА #0, замер 10.12).
 *
 * Значение берётся из поля `posts.source.sourceUrl`, а его пишет **приёмник
 * конвейера** (`/api/ingest/posts` — тело запроса) и **редактор в админке**
 * (поле не `readOnly`). То есть это данные, которые может задать человек или
 * внешний конвейер.
 *
 * А правило безопасности URL в проекте ЕСТЬ, и оно — платформенное:
 * `safeHref` = `sanitizeUrl` из `payload/shared`, тот же список схем, что у
 * Payload в его собственном серверном рендерере ссылки (http/https/mailto/tel
 * и относительные адреса; остальное — `#`). Проверка при СОХРАНЕНИИ (`validateUrl`
 * у Payload) не отсекает опасные схемы — замерено на Payload 3.90.1:
 * `validateUrl('javascript:alert(1)')` → `true`. То есть правило обязано быть
 * и на выводе.
 *
 * И оно на выводе ЕСТЬ — но только для одной ссылки: ссылка в ТЕКСТЕ материала
 * (`lib/RichText.tsx` → `safeHref`). А ссылка «Источник» шла в `href` СЫРЫМ
 * значением поля. То есть одно правило было применено к одной форме ссылки, а
 * ко второй — нет: разъезд молчаливый (ни сборка, ни тесты его не видят).
 *
 * Побайтно прежний вывод: для обычного адреса `sanitizeUrl` отдаёт его без
 * изменений, а ссылки без адреса (пусто, null) не показываются вовсе — как и
 * было.
 */
export const originHref = (post: { source?: PostSourceFields | null }): string | null => {
  const url = postSourceUrlOf(post)
  // Адреса нет — и ссылки нет. Пустая строка — это тоже «адреса нет»
  // (`??` её не поймал бы, а адрес-то пустой).
  if (!url) return null
  return safeHref(url)
}

export const toCard = (post: Post): PostCard => ({
  id: post.id,
  address: postAddress(post),
  title: post.title,
  date: postDate(post),
  rubric: post.rubric ?? null,
  summary: excerpt(post),
  coverUrl: mediaUrl(post.cover),
  [POST_SOURCE_URL_FIELD]: postSourceUrlOf(post),
})

export async function findPublishedPosts(limit = POSTS_PER_PAGE): Promise<PostCard[]> {
  const docs = await findPublished<'posts'>({
    collection: 'posts',
    // Сортировка — по полю даты публикации, имя берётся из общего модуля
    // (`fields/publishedAt.ts`), а не пишется руками.
    sort: `-${PUBLISHED_AT_FIELD}`,
    limit,
    depth: 1,
  })
  return docs.map(toCard)
}

export async function findPostBySlug(slug: string): Promise<Post | null> {
  const docs = await findPublished<'posts'>({
    collection: 'posts',
    // Только свой отбор: условие «опубликован» добавляет сам хелпер
    // (`lib/published.ts` → `publishedWhere`). Раньше оно было дописано здесь
    // руками — вторым текстом одного и того же правила.
    where: { slug: { equals: slug } },
    limit: 1,
    depth: 1,
  })
  const bySlug = docs[0] ?? null
  if (bySlug) return bySlug

  // Запасной путь: материал БЕЗ слага адресуется по id (`postAddress`). Такие
  // записи могли остаться в базе до правки поля слага — иначе они были бы
  // недостижимы: адрес `/news/<id>` не нашёлся бы ни по одному слагу.
  const id = postIdFromAddress(slug)
  if (id === null) return null
  const byId = await findPublished<'posts'>({
    collection: 'posts',
    where: { id: { equals: id } },
    limit: 1,
    depth: 1,
  })
  const post = byId[0] ?? null
  // Только материалы без слага: у поста со слагом числовой адрес был бы
  // лишним дублем (тот же материал по двум адресам).
  return post && !post.slug ? post : null
}

// id → url для upload-узлов richText (gallery уже populated с depth 1).
export const mediaMapOf = (post: Post): Record<string, string | undefined> => {
  const map: Record<string, string | undefined> = {}
  for (const m of post.gallery ?? []) {
    if (m && typeof m === 'object') map[String((m as Media).id)] = (m as Media).url ?? undefined
  }
  const cover = post.cover
  if (cover && typeof cover === 'object') map[String((cover as Media).id)] = (cover as Media).url ?? undefined
  return map
}
