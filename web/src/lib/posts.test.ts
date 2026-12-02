// Лид новости для ленты (`toCard`).
//
// ⚠️ ПОЧЕМУ ТЕСТ ПОЯВИЛСЯ (разбор #498): `lib/posts.ts` раньше держал СВОЮ
// копию чтения published и импортировал `@payload-config` — алиаса, которого
// нет в vitest-конфиге, то есть модуль нельзя было проверить без БД. Теперь
// чтение published живёт в `lib/published.ts` (один хелпер на все публичные
// страницы), а `posts.ts` берёт только чистые функции — и проверяется без БД.
import { describe, expect, it } from 'vitest'

import {
  POSTS_PER_PAGE,
  postAddress,
  postGalleryPhotos,
  postIdFromAddress,
  RUBRIC_LABEL,
  toCard,
} from './posts'
import type { Post } from '../payload-types'

const post = (over: Partial<Post> = {}): Post =>
  ({
    id: 1,
    slug: 'zagolovok',
    title: 'Заголовок',
    date: '2026-07-01',
    publishedAt: '2026-07-02',
    rubric: 'festival',
    summary: '',
    content: null,
    cover: null,
    gallery: [],
    source: { vkPostId: '-1_1', sourceUrl: 'https://vk.com/wall-1_1' },
    ...over,
  }) as unknown as Post

describe('лид новости', () => {
  it('свой лид — как есть', () => {
    expect(toCard(post({ summary: '  Коротко о главном  ' })).summary).toBe('Коротко о главном')
  })

  it('без лида — начало первого абзаца', () => {
    const withText = post({
      content: {
        root: {
          type: 'root',
          children: [
            {
              type: 'paragraph',
              children: [{ text: 'Первый абзац новости.' }],
            },
          ],
        },
      },
    } as unknown as Partial<Post>)
    expect(toCard(withText).summary).toBe('Первый абзац новости.')
  })

  it('длинный абзац обрезается до 180 знаков с многоточием', () => {
    const long = 'я'.repeat(400)
    const withText = post({
      content: {
        root: {
          type: 'root',
          children: [{ type: 'paragraph', children: [{ text: long }] }],
        },
      },
    } as unknown as Partial<Post>)
    const summary = toCard(withText).summary
    expect(summary.length).toBe(181)
    expect(summary.endsWith('…')).toBe(true)
  })

  it('дата новости — из `date`, а без него — из даты публикации', () => {
    expect(toCard(post()).date).toBe('2026-07-01')
    expect(toCard(post({ date: null })).date).toBe('2026-07-02')
    expect(toCard(post({ date: null, publishedAt: null })).date).toBeNull()
  })

  it('обложка и ссылка на оригинал — из развёрнутых данных', () => {
    const card = toCard(
      post({
        cover: { id: 7, url: '/api/media/file/x.png' } as never,
        source: { vkPostId: '-1_1', sourceUrl: 'https://vk.com/wall-1_1' },
      }),
    )
    expect(card.coverUrl).toBe('/api/media/file/x.png')
    expect(card.sourceUrl).toBe('https://vk.com/wall-1_1')
  })
})

describe('мелочи ленты', () => {
  it('без слага — в адрес идёт id', () => {
    expect(toCard(post({ slug: undefined })).slug).toBe('1')
  })

  it('рубрики известны и не пусты', () => {
    for (const [key, label] of Object.entries(RUBRIC_LABEL)) {
      expect(label.length, key).toBeGreaterThan(0)
    }
  })

  it('размер ленты на страницу — прежний', () => {
    expect(POSTS_PER_PAGE).toBe(20)
  })
})

// ⚠️ ЗАЧЕМ ЭТОТ НАБОР (промт КАРМАНА #887, замер 02.12): пустой слаг — это не
// адрес, а его отсутствие. Раньше `post.slug ?? String(post.id)` подставлял id
// только когда слага НЕ БЫЛО (null/undefined), а пустая строка проходила как
// есть: ссылка из ленты вела на `/news/` (на ленту), а материал оставался
// недостижимым. Теперь адрес у материста всегда есть.
describe('адрес материала', () => {
  it('слаг — как есть', () => {
    expect(postAddress(post())).toBe('zagolovok')
  })

  it('пустой слаг — id, а не пустой адрес', () => {
    expect(postAddress(post({ slug: '' }))).toBe('1')
    expect(postAddress(post({ slug: null }))).toBe('1')
    expect(postAddress(post({ slug: undefined }))).toBe('1')
  })

  it('в ленте — тот же адрес, что и на странице материала', () => {
    expect(toCard(post({ slug: '' })).slug).toBe('1')
    expect(toCard(post({ slug: 'zagolovok' })).slug).toBe('zagolovok')
  })

  it('числовой адрес — id, не-числовой — нет', () => {
    expect(postIdFromAddress('5')).toBe(5)
    expect(postIdFromAddress('abc')).toBeNull()
    expect(postIdFromAddress('')).toBeNull()
    expect(postIdFromAddress('-1')).toBeNull()
    expect(postIdFromAddress('1.5')).toBeNull()
  })
})

// ── Фотографии материала: обложка не показывается дважды ─────────────────────
//
// ⚠️ ЗАЧЕМ (промт КАРМАНА #905, замер 02.12). Приёмник ВК кладёт в поле
// `gallery` все переложенные фото, ПЕРВОЕ из которых — обложка
// (`lib/ingest.ts` → `buildPostData`: `cover: mediaIds[0]`, `gallery: mediaIds`).
// Страница материала показывала обложку отдельно (шапкой) и потом — всю
// галерею целиком: то есть одна и та же фотография выходила на странице
// дважды. Сетка должна показывать только те снимки, которых ещё не было
// шапкой.
describe('фотографии материала', () => {
  const media = (id: number) => ({ id, url: `/api/media/file/${id}.jpg` }) as never

  it('обложка не повторяется в сетке', () => {
    const photos = postGalleryPhotos({
      cover: media(5),
      gallery: [media(5), media(6), media(7)],
    })
    expect(photos.map((m) => m.id)).toEqual([6, 7])
  })

  it('обложки нет — галерея как есть', () => {
    const photos = postGalleryPhotos({ cover: null, gallery: [media(6), media(7)] })
    expect(photos.map((m) => m.id)).toEqual([6, 7])
  })

  it('одна фотография (она же обложка) — сетки нет', () => {
    const photos = postGalleryPhotos({ cover: media(5), gallery: [media(5)] })
    expect(photos).toEqual([])
  })

  it('мусор в поле галереи не ломает правило', () => {
    expect(postGalleryPhotos({ cover: media(5), gallery: null })).toEqual([])
    expect(postGalleryPhotos({ cover: null, gallery: undefined })).toEqual([])
  })

  it('обложка-id (связь не развернулась) — тоже исключается', () => {
    const photos = postGalleryPhotos({
      cover: 5,
      gallery: [media(5), media(6)],
    })
    expect(photos.map((m) => m.id)).toEqual([6])
  })
})
