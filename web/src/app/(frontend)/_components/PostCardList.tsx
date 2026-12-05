import Link from 'next/link'
import React from 'react'

import { type PostCard } from '../../../lib/posts'
import { postHref } from '../../../lib/postAddress'

import { PostDate } from './PostDate'
import { RubricBadge } from './RubricBadge'

// Карточки новостей: лента /news и блок «Новости» на главной.
//
// ⚠️ Ссылка на материал — по общему правилу (`lib/postAddress.ts` → `postHref`):
// адрес закодирован, потому что слаг бывает кириллическим. Раньше путь
// собирался руками здесь (`/news/…` — два раза в одном файле), то есть правило
// «как адресоваться материалу» было написано ещё и здесь (промт КАРМАНА #1279).
export function PostCardList({ posts, heading = 'h2' }: { posts: PostCard[]; heading?: 'h2' | 'h3' }) {
  const H = heading
  return (
    <div className="post-list">
      {posts.map((p) => (
        <article className="post-card" key={p.id}>
          {p.coverUrl ? (
            <Link href={postHref(p.address)} className="post-card__cover" aria-hidden tabIndex={-1}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.coverUrl} alt="" loading="lazy" />
            </Link>
          ) : null}
          <div className="post-card__body">
            <p className="post-card__meta">
              {/* Дата материала — общий компонент (`_components/PostDate.tsx`):
                  правило показа и разметка — одни и те же, что и на странице
                  материала (промт КАРМАНА #1188). */}
              <PostDate date={p.date} />
              {/* Бейдж рубрики — общий компонент (`_components/RubricBadge.tsx`):
                  правило показа и разметка — одни и те же, что и на странице
                  материала (промт КАРМАНА #1173). */}
              <RubricBadge rubric={p.rubric} />
            </p>
            <H className="post-card__title">
              <Link href={postHref(p.address)}>{p.title}</Link>
            </H>
            {p.summary ? <p className="post-card__summary">{p.summary}</p> : null}
          </div>
        </article>
      ))}
    </div>
  )
}
