// Лид новости для ленты (`toCard`).
//
// ⚠️ ПОЧЕМУ ТЕСТ ПОЯВИЛСЯ (разбор #498): `lib/posts.ts` раньше держал СВОЮ
// копию чтения published и импортировал `@payload-config` — алиаса, которого
// нет в vitest-конфиге, то есть модуль нельзя было проверить без БД. Теперь
// чтение published живёт в `lib/published.ts` (один хелпер на все публичные
// страницы), а `posts.ts` берёт только чистые функции — и проверяется без БД.
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import {
  POSTS_PER_PAGE,
  postAddress,
  postDate,
  postGalleryPhotos,
  postIdFromAddress,
  toCard,
} from './posts'
import { RichText } from './RichText'
import { RUBRIC_LABEL } from './rubrics'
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

// ── Фотографии материала: снимок из текста не показывается в сетке ───────────
//
// ⚠️ ЗАЧЕМ (промт КАРМАНА #1036, замер 03.12). Приёмник ВК раскладывает
// переложенные снимки МЕЖДУ АБЗАЦАМИ текста (`lib/ingest.ts` → `buildContent`:
// «картинки не копятся в хвосте, а расставляются между абзацами равномерно»)
// и одновременно кладёт их в поле `gallery` (`buildPostData`: `gallery: mediaIds`).
//
// Правило сетки (разбор #905) перечисляло только ШАПКУ («в сетке — только те
// снимки, которых ещё не было шапкой») — то есть про текст оно забыло. Итог:
// снимок, уже стоящий в тексте, попадал в сетку ВТОРЫМ разом.
//
// Замер (рендер страницы материала, 03.12): 4 картинки на 3 фотографии —
// `/media/one.jpg` и `/media/two.jpg` по два раза на одной странице.
describe('фотографии материала: сетка не повторяет текст', () => {
  const media = (id: number) => ({ id, url: `/api/media/file/${id}.jpg` }) as never

  /** Текст с узлами `upload` (v3: relationTo/value на узле) — как кладёт приёмник. */
  const contentWith = (ids: number[]) => ({
    root: {
      type: 'root',
      children: ids.map((id) => ({
        type: 'upload',
        version: 3,
        format: '',
        id: 'abc',
        fields: {},
        relationTo: 'media',
        value: id,
      })),
    },
  })

  it('снимок, уже стоящий в тексте, в сетку не попадает', () => {
    const photos = postGalleryPhotos({
      cover: media(5),
      gallery: [media(5), media(6), media(7)],
      content: contentWith([6, 7]),
    })
    expect(photos.map((m) => m.id)).toEqual([])
  })

  it('снимок, которого в тексте нет, в сетке остаётся', () => {
    const photos = postGalleryPhotos({
      cover: media(5),
      gallery: [media(5), media(6), media(7)],
      content: contentWith([6]),
    })
    expect(photos.map((m) => m.id)).toEqual([7])
  })

  it('старый узел upload (связь в fields) — тоже узнаётся', () => {
    const photos = postGalleryPhotos({
      cover: media(5),
      gallery: [media(5), media(6)],
      content: {
        root: {
          type: 'root',
          children: [{ type: 'upload', fields: { relationTo: 'media', value: 6 } }],
        },
      },
    })
    expect(photos.map((m) => m.id)).toEqual([])
  })

  // ⚠️ ГЛАВНАЯ ПРОВЕРКА — на ВИДИМОМ выводе. Раньше дефект жил там, где человек
  // его читает, и не был пойман: страницу материала не рендерил никто.
  it('на странице каждый снимок показан ОДИН раз', () => {
    const cover = { id: 5, url: '/media/cover.jpg' } as never
    const gallery = [
      { id: 5, url: '/media/cover.jpg' },
      { id: 6, url: '/media/one.jpg' },
      { id: 7, url: '/media/two.jpg' },
    ] as never
    const content = {
      root: {
        type: 'root',
        children: [
          { type: 'paragraph', children: [{ text: 'Первый абзац.' }] },
          { type: 'upload', version: 3, fields: {}, relationTo: 'media', value: 6 },
          { type: 'paragraph', children: [{ text: 'Второй абзац.' }] },
          { type: 'upload', version: 3, fields: {}, relationTo: 'media', value: 7 },
        ],
      },
    }

    const photos = postGalleryPhotos({ cover, gallery, content })
    const inline = renderToStaticMarkup(
      React.createElement(RichText, { data: content, mediaMap: { '5': '/media/cover.jpg', '6': '/media/one.jpg', '7': '/media/two.jpg' } }),
    )
    const grid = renderToStaticMarkup(
      React.createElement(
        'div',
        null,
        photos.map((m) => React.createElement('img', { key: m.id, src: m.url, alt: '' })),
      ),
    )

    const urls = [...inline.matchAll(/<img[^>]*src="([^"]+)"/g), ...grid.matchAll(/<img[^>]*src="([^"]+)"/g)].map(
      (m) => m[1],
    )
    // Каждая фотография — ровно один раз на странице.
    expect(urls.sort()).toEqual(['/media/one.jpg', '/media/two.jpg'])
  })
})

// ── Дата материала: одно правило на ленту и страницу ─────────────────────────
//
// ⚠️ Правило «своя дата, иначе дата публикации» было написано дважды: в ленте
// (`toCard`) и на странице материала. Расхождение выглядело бы как «в ленте
// одна дата, на странице другая» — а это ровно тот случай, где правило
// написано дважды и разъезжается при первой же правке.
describe('дата материала', () => {
  it('своя дата — приоритетна', () => {
    expect(postDate({ date: '2026-07-01', publishedAt: '2026-07-02' })).toBe('2026-07-01')
  })

  it('без своей даты — дата публикации', () => {
    expect(postDate({ date: null, publishedAt: '2026-07-02' })).toBe('2026-07-02')
  })

  it('нет ни той, ни другой — даты нет', () => {
    expect(postDate({ date: null, publishedAt: null })).toBeNull()
    expect(postDate({})).toBeNull()
  })

  it('лента берёт ту же дату, что и страница материала', () => {
    expect(toCard(post({ date: null })).date).toBe(postDate(post({ date: null })))
  })
})
