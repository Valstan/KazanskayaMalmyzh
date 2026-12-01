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

export const toCard = (post: Post): PostCard => ({
  id: post.id,
  slug: post.slug ?? String(post.id),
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
  return docs[0] ?? null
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

export const fmtDate = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Moscow' })
