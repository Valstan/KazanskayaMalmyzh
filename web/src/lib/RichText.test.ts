import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { inlineMediaIds, RichText, safeHref, vkEmbedUrl } from './RichText'

// Рендер ссылки в тексте поста — правило схемы URL.
//
// ⚠️ ГДЕ БЫЛА ДЫРА (разбор #832). Наш рендерер — вторая реализация того, что
// Payload делает сам, и правила разошлись: Payload пропускает в ссылку только
// безопасные схемы (`sanitizeUrl` из `payload/shared` — тот же список, что в его
// собственном серверном рендерере ссылки), а мы отдавали `fields.url` в `href`
// как есть.
//
// Источник значения — админка: поле `content` у постов правится редактором
// (`adminOrEditor`), то есть это данные, которые может ввести человек с
// правами редактора, а не только админ. Проверка схемы при сохранении
// (`validateUrl`) отсекает лишь часть небезопасного — `data:` проходит.

const linkHtml = (url: string): string => {
  const data = {
    root: {
      type: 'root',
      children: [
        {
          type: 'paragraph',
          children: [
            {
              type: 'link',
              fields: { url, newTab: true, linkType: 'custom' },
              children: [{ type: 'text', text: 'нажми' }],
            },
          ],
        },
      ],
    },
  }
  return renderToStaticMarkup(RichText({ data }))
}

describe('safeHref — схема ссылки', () => {
  it('небезопасные схемы заменяются на «#»', () => {
    expect(safeHref('javascript:alert(1)')).toBe('#')
    expect(safeHref('data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==')).toBe('#')
    expect(safeHref('vbscript:msgbox(1)')).toBe('#')
  })

  it('обычные адреса не меняются', () => {
    expect(safeHref('https://ok.example/x')).toBe('https://ok.example/x')
    expect(safeHref('http://ok.example/x')).toBe('http://ok.example/x')
    expect(safeHref('mailto:a@b.ru')).toBe('mailto:a@b.ru')
    expect(safeHref('tel:+78001234567')).toBe('tel:+78001234567')
    expect(safeHref('/news/slug')).toBe('/news/slug')
    expect(safeHref('#anchor')).toBe('#anchor')
    expect(safeHref('vk.com/video123_456')).toBe('vk.com/video123_456')
  })
})

describe('RichText — ссылка в тексте', () => {
  it('небезопасная схема не попадает в href', () => {
    const html = linkHtml('javascript:alert(1)')
    expect(html).not.toContain('javascript:')
    expect(html).toContain('href="#"')
  })

  it('data:-ссылка не попадает в href', () => {
    const html = linkHtml('data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==')
    expect(html).not.toContain('data:text/html')
    expect(html).toContain('href="#"')
  })

  it('обычная ссылка работает как прежде', () => {
    const html = linkHtml('https://ok.example/x')
    expect(html).toContain('href="https://ok.example/x"')
    expect(html).toContain('rel="noopener"')
  })

  it('видео ВК встраивается плеером', () => {
    const html = linkHtml('https://vk.com/video-217788511_5327')
    expect(html).toContain('<iframe')
    expect(html).toContain('https://vk.com/video_ext.php?oid=-217788511&amp;id=5327')
  })

  it('чужая ссылка с куском «vk.com/video…» остаётся ссылкой', () => {
    // ⚠️ РЕД ПРОГОН (промт КАРМАНА #1129). Распознавание видео ВК искало
    // «vk.com/video…» ПО ВСЕЙ СТРОКЕ, без проверки адреса. Поэтому ссылка на
    // чужой сайт, в адресе которого этот куск случайно стоит, превращалась в
    // iframe чужого видео — и настоящая ссылка пропадала из материала.
    const html = linkHtml('https://example.com/?u=vk.com/video1_2')
    expect(html).not.toContain('<iframe')
    expect(html).toContain('href="https://example.com/?u=vk.com/video1_2"')
  })

  // ⚠️ ПУСТОЙ АДРЕС (промт КАРМАНА #1459, замер 09.12). Раньше стояло
  // `String(fields.url ?? '#')`: `??` не ловит пустую строку, а `sanitizeUrl('')`
  // отдаёт ПУСТУЮ строку — то есть в `href` попадало `href=""`. Браузер понимает
  // пустой `href` как адрес ТЕКУЩЕЙ страницы, то есть клик по ссылке просто
  // перезагружал страницу, а задуманный запасной `#` не срабатывал никогда.
  //
  // Пустой адрес — не гипотеза: импорт DOM в Payload отдаёт
  // `url: domNode.getAttribute('href') ?? ''`, то есть очищенная ссылка
  // приходит пустой строкой.
  it('пустой адрес ссылки — «#», а не адрес текущей страницы', () => {
    const html = linkHtml('')
    expect(html).toContain('href="#"')
    expect(html).not.toContain('href=""')
  })

  it('адрес из одних пробелов — тоже «#»', () => {
    const html = linkHtml('   ')
    expect(html).toContain('href="#"')
    expect(html).not.toContain('href=""')
  })
})

// ── Картинка в тексте: рендерер и правило сетки согласованы (#1459) ───────────
//
// ⚠️ ГДЕ БЫЛА ДЫРА (замер 09.12). Правило сетки («в сетке — то, чего ещё не было
// показано», `lib/posts.ts` → `postGalleryPhotos`) опирается на `inlineMediaIds` —
// список снимков В ТЕКСТЕ, а он обходит дерево ВГЛУБЬ: узел `upload` может
// лежать внутри абзаца, списка или колонки.
//
// А рендерер рисовал `upload` ТОЛЬКО на верхнем уровне: вложенный узел попадал
// в ветку «прочее» и не рисовался вовсе. То есть снимок не показывался НИ В
// ТЕКСТЕ, НИ В СЕТКЕ — правило сетки его оттуда убрало («уже показан»), а
// рендерер не показал. Снимок ПРОПАДАЛ со страницы.
//
// Правило теперь одно: что рендерер показывает — то и правило сетки считает
// показанным. Проверяется ФАКТОМ (рендер + список), а не написанием.

const nestedUploadContent = {
  root: {
    type: 'root',
    children: [
      {
        type: 'paragraph',
        children: [{ type: 'upload', relationTo: 'media', value: 42, version: 3 }],
      },
      { type: 'upload', relationTo: 'media', value: 43, version: 3 },
      {
        type: 'paragraph',
        children: [{ type: 'text', text: 'текст' }],
      },
    ],
  },
}

const MEDIA_MAP = { '42': '/media/42.jpg', '43': '/media/43.jpg' }

describe('картинка в тексте', () => {
  it('вложенная в абзац картинка показывается', () => {
    const html = renderToStaticMarkup(
      RichText({ data: nestedUploadContent, mediaMap: MEDIA_MAP }),
    )
    expect(html).toContain('/media/42.jpg')
  })

  it('правило сетки и рендерер показывают одно и то же', () => {
    // Правило сетки убирает из сетки снимки, которые `inlineMediaIds` назвал
    // показанными в тексте. Значит каждый из них рендерер обязан показать —
    // иначе снимок исчезает со страницы целиком.
    const html = renderToStaticMarkup(
      RichText({ data: nestedUploadContent, mediaMap: MEDIA_MAP }),
    )
    for (const id of inlineMediaIds(nestedUploadContent)) {
      expect(html, `снимок ${id} должен быть показан`).toContain(`/media/${id}.jpg`)
    }
  })

  it('снимок без медиа в тексте не рисуется — и в сетку не попадает', () => {
    const html = renderToStaticMarkup(
      RichText({ data: nestedUploadContent, mediaMap: { '43': '/media/43.jpg' } }),
    )
    expect(html).not.toContain('/media/42.jpg')
  })
})

describe('vkEmbedUrl — адрес видео ВК', () => {
  it('видео ВК распознаётся по адресу ВК', () => {
    expect(vkEmbedUrl('https://vk.com/video-217788511_5327')).toBe(
      'https://vk.com/video_ext.php?oid=-217788511&id=5327',
    )
    expect(vkEmbedUrl('https://m.vk.com/video-217788511_5327')).toBe(
      'https://vk.com/video_ext.php?oid=-217788511&id=5327',
    )
  })

  it('адрес без схемы — тоже адрес ВК', () => {
    expect(vkEmbedUrl('vk.com/video1_2')).toBe('https://vk.com/video_ext.php?oid=1&id=2')
  })

  it('готовый плеер ВК отдаётся как есть', () => {
    expect(vkEmbedUrl('https://vk.com/video_ext.php?oid=1&id=2')).toBe(
      'https://vk.com/video_ext.php?oid=1&id=2',
    )
  })

  it('чужой адрес с куском «vk.com/video…» — не видео', () => {
    // ⚠️ КРАСНЫЙ ПРОГОН ДО ПРАВКИ (промт КАРМАНА #1129). Прежнее правило
    // искало «vk.com/video…» по всей строке, и любой из этих адресов
    // превращался в iframe чужого видео вместо ссылки.
    expect(vkEmbedUrl('https://example.com/?u=vk.com/video1_2')).toBeNull()
    expect(vkEmbedUrl('https://evil.example/vk.com/video-999_888')).toBeNull()
    expect(vkEmbedUrl('mailto:info@vk.com/video1_2')).toBeNull()
    expect(vkEmbedUrl('/news/vk.com/video1_2')).toBeNull()
  })

  it('похожие адреса ВК остаются ссылками', () => {
    expect(vkEmbedUrl('https://vk.com/videos-217788511_5327')).toBeNull()
    expect(vkEmbedUrl('https://vk.com/video?z=video-217788511_5327')).toBeNull()
    expect(vkEmbedUrl('https://vk.com.evil.example/video1_2')).toBeNull()
  })
})
