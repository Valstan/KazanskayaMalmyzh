import type { Media, Post } from '../payload-types'

import { findPublished } from './published'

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

export const RUBRIC_LABEL: Record<string, string> = {
  festival: 'Праздник',
  prep: 'Подготовка и заявки',
  crafts: 'Ремёсла и мастера',
  culture: 'Культура района',
  history: 'История',
  other: 'Другое',
}

export const POSTS_PER_PAGE = 20

export type PostCard = {
  id: number
  slug: string
  title: string
  date: string | null
  rubric: string | null
  summary: string
  coverUrl: string | null
  sourceUrl: string | null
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

/**
 * Адрес материала: слаг, а если его нет — id.
 *
 * ⚠️ ЗАЧЕМ (промт КАРМАНА #887, замер 02.12): пустой слаг — это не адрес, а
 * его отсутствие. Раньше было `post.slug ?? String(post.id)`, то есть id
 * подставлялся только когда слага НЕ БЫЛО (null/undefined), а пустая строка
 * проходила как есть. Итог: ссылка из ленты вела на `/news/` (на ленту), а
 * материал оставался недостижимым. Теперь адрес у материста всегда есть.
 */
export const postAddress = (post: { id: number | string; slug?: string | null }): string =>
  post.slug && post.slug.length > 0 ? post.slug : String(post.id)

/**
 * id из адреса — только если адрес это целое положительное число.
 *
 * Запасной путь для записей, созданных ДО правки поля слага: они остались с
 * пустым слагом в базе, и адресуются по id (см. `findPostBySlug`).
 */
export const postIdFromAddress = (address: string): number | null => {
  if (!/^\d+$/.test(address)) return null
  const id = Number(address)
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

export const toCard = (post: Post): PostCard => ({
  id: post.id,
  slug: postAddress(post),
  title: post.title,
  date: post.date ?? post.publishedAt ?? null,
  rubric: post.rubric ?? null,
  summary: excerpt(post),
  coverUrl: mediaUrl(post.cover),
  sourceUrl: post.source?.sourceUrl ?? null,
})

export async function findPublishedPosts(limit = POSTS_PER_PAGE): Promise<PostCard[]> {
  const docs = await findPublished<'posts'>({
    collection: 'posts',
    sort: '-publishedAt',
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
