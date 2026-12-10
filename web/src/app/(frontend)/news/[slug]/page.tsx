import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { Hero } from '../../_components/Hero'
import { PostDate } from '../../_components/PostDate'
import { RubricBadge } from '../../_components/RubricBadge'
import { RichText } from '../../../../lib/RichText'
import { findPostBySlug, mediaMapOf, originHref, postDate, postGalleryPhotos } from '../../../../lib/posts'
import { postPath } from '../../../../lib/postAddress'
import type { Media } from '../../../../payload-types'

export const dynamic = 'force-dynamic'

// ⚠️ ПАРАМЕТР МАРШРУТА УЖЕ ДЕКОДИРОВАН (промт КАРМАНА #905, замер 02.12).
//
// Next декодирует параметры маршрута сам: `next/dist/shared/lib/router/utils/
// route-matcher.js` → `decodeURIComponent` для каждого параметра (а сервер
// зовёт этот матчер в `server/base-server.js` → `getRouteMatcher`). Замер на
// нашем own next 16.4.5:
//
//   '/news/%25'          → params.slug = '%'   (уже декодирован)
//   '/news/%D0%BC%D1%8B' → params.slug = 'мы'  (уже декодирован)
//   '/news/%'            → DecodeError → Next отвечает 400 сам
//
// Раньше здесь стояло `decodeURIComponent(slug)` — ВТОРОЕ декодирование. Для
// нормального слага оно было безобидным no-op, а `/news/%25` (корректная
// кодировка знака «%») приходил как params.slug = '%', и второй
// `decodeURIComponent('%')` бросал `URIError: URI malformed` — страница падала
// 500 вместо 404 на мусорном адресе.
//
// Правило: параметр берём КАК ЕСТЬ. Проверка — `page.test.ts` рядом.
type Args = { params: Promise<{ slug: string }> }

export async function generateMetadata({ params }: Args): Promise<Metadata> {
  const { slug } = await params
  const post = await findPostBySlug(slug)
  if (!post) return { title: 'Новость не найдена' }
  const cover = post.cover && typeof post.cover === 'object' ? (post.cover as Media).url : null
  return {
    title: post.title,
    description: post.summary ?? undefined,
    openGraph: cover ? { images: [{ url: cover }] } : undefined,
    // Слаг берётся из найденной записи, а не из адреса: адрес приходит
    // процентно-закодированным, и canonical из него указывал бы на другую строку,
    // чем тот же материал, открытый по ссылке из ленты. Адрес — тот же, что и
    // в ленте, и по одному правилу (`lib/postAddress.ts` → `postPath`): у
    // материста без слага это id.
    alternates: { canonical: postPath(post) },
  }
}

export default async function PostPage({ params }: Args) {
  const { slug } = await params
  const post = await findPostBySlug(slug)
  if (!post) notFound()

  const date = postDate(post)
  const cover = post.cover && typeof post.cover === 'object' ? (post.cover as Media) : null
  // Сетка — снимки, которых ещё НЕ было показано: ни шапкой (обложка), ни
  // текстом (приёмник раскладывает снимки между абзацами). Правило одно — в
  // `lib/posts.ts` → `postGalleryPhotos`; раньше оно перечисляло только шапку,
  // и снимок из текста выходил на странице дважды (промт КАРМАНА #1036).
  const gallery = postGalleryPhotos(post)
  // Ссылка на оригинал — тем же владельцем, что и лента (`lib/posts.ts`):
  // правило «где в посте ссылка на оригинал» одно, а не два (промт КАРМАНА
  // #1239).
  //
  // ⚠️ Адрес — ПО ПРАВИЛУ БЕЗОПАСНОСТИ URL ПЛАТФОРМЫ (промт КАРМАНА #0, замер
  // 10.12). Раньше здесь стояло сырое `postSourceUrlOf(post)`, то есть значение
  // поля `source.sourceUrl` шло в `href` как есть. А это значение пишет
  // приёмник конвейера (тело запроса) и редактор в админке — то есть задаёт его
  // внешний конвейер или человек, а правило безопасности URL в проекте есть, и
  // оно платформенное (`safeHref` = `sanitizeUrl` из `payload/shared`).
  //
  // То есть правило было применено к ссылке в ТЕКСТЕ материала
  // (`lib/RichText.tsx` → `safeHref`), а к этой — нет: разъезд молчаливый.
  // Проверка при сохранении (`validateUrl` у Payload) опасные схемы не отсекает
  // (замерено на 3.90.1), то есть правило обязано быть и на выводе.
  const originUrl = originHref(post)

  return (
    <main className="page page--inner page--news page--post">
      <Hero image="malmyzh-lavka.jpg" kicker="Новости" title={post.title} decor="chronicle">
        <p className="post__meta">
          {/* Дата материала — общий компонент (`_components/PostDate.tsx`): правило
              показа и разметка — одни и те же, что и в ленте (промт КАРМАНА
              #1188). */}
          <PostDate date={date} />
          {/* Бейдж рубрики — общий компонент (`_components/RubricBadge.tsx`):
              то же правило показа и та же разметка, что и в ленте
              (промт КАРМАНА #1173). */}
          <RubricBadge rubric={post.rubric} />
        </p>
      </Hero>
      <div className="wrap page-shell">
        <div className="flourish" aria-hidden />
        <article className="section section--tight post">
          {cover?.url ? (
            <figure className="post__cover">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={cover.url} alt={cover.alt ?? ''} />
              {cover.caption ? <figcaption>{cover.caption}</figcaption> : null}
            </figure>
          ) : null}
          {post.summary ? <p className="lead">{post.summary}</p> : null}
          <div className="post__body">
            <RichText data={post.content} mediaMap={mediaMapOf(post)} />
          </div>
          {gallery.length > 0 ? (
            <div className="photo-grid post__gallery">
              {gallery.map((m) =>
                m.url ? (
                  <a key={m.id} className="photo-grid__item" href={m.url} target="_blank" rel="noopener">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={m.url} alt={m.alt ?? ''} loading="lazy" />
                  </a>
                ) : null,
              )}
            </div>
          ) : null}
          <p className="muted post__source">
            {originUrl ? (
              <>
                Источник:{' '}
                <a href={originUrl} rel="nofollow noopener noreferrer" target="_blank">
                  публикация во ВКонтакте
                </a>
                .{' '}
              </>
            ) : null}
            <Link href="/news">← Все новости</Link>
          </p>
        </article>
      </div>
    </main>
  )
}
