import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { RichText, safeHref } from './RichText'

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
})
