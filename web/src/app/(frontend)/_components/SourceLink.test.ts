import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { SourceLink } from './SourceLink'

// Показ источника фотографии — видимый вывод закреплён (промт КАРМАНА #0,
// замер 10.12).
//
// ⚠️ ЗАЧЕМ БАЙТОВАЯ СВЕРКА. Показ источника был написан руками в четырёх
// местах, и правило «есть адрес — ссылка, нет — подпись текстом» разошлось
// копиями: три разных `rel` и стрелочка «↗» на одной странице. Правка такого
// правила — это правка ВИДИМОГО вывода (подпись источника под кадром, то есть
// атрибуция), и ни сборка, ни сторож этого не поймали бы: атрибут ссылки —
// это строка, а не ошибка типа.
//
// Поэтому здесь сравнивается «старое vs новое» — а не «новое само с собой»:
// прежняя разметка собрана здесь же, через `createElement`, и её вывод должен
// совпасть с выводом общего компонента.
//
// ⚠️ ОДНО РАЗЛИЧИЕ НАЗВАНО. На странице источников прежняя разметка шла
// `href target rel`, а общий компонент даёт `href rel target` — то есть порядок
// АТРИБУТОВ внутри тега. Порядок атрибутов в HTML не значим (ни читателю, ни
// разборщику), а текст, адрес и набор атрибутов — прежние. Проверка ниже
// сравнивает поэтому не строки целиком, а тот же тег с отсортированными
// атрибутами: так видно, что различается именно порядок, а не содержание.
import type { PhotoCredit } from '../../../lib/photoSources'

/** Прежняя разметка страницы года и галереи: `href rel target`. */
const oldLink = (credit: PhotoCredit, rel: string, suffix = ''): React.ReactElement =>
  createElement('a', { href: credit.url, rel, target: '_blank' }, credit.label, suffix)

/** Прежняя разметка страницы источников: `href target rel`. */
const oldLinkSourcesPage = (credit: PhotoCredit, rel: string, suffix = ''): React.ReactElement =>
  createElement('a', { href: credit.url, target: '_blank', rel }, credit.label, suffix)

/** Тег с атрибутами, отсортированными по имени: порядок не значим. */
const attrsSorted = (html: string): string => {
  const match = html.match(/^<a\s+([^>]*)>([\s\S]*)<\/a>$/)
  if (!match) return html
  const attrs = (match[1] ?? '').trim().split(/\s+/).sort()
  return `<a ${attrs.join(' ')}>${match[2] ?? ''}</a>`
}

const withUrl: PhotoCredit = { label: '«Первый Малмыжский», ВКонтакте', url: 'https://vk.com/wall-86517261_108514' }
const withoutUrl: PhotoCredit = { label: 'Фотоархив оргкомитета Ярмарки Казанской', url: null }

describe('показ источника фотографии — видимый вывод прежний', () => {
  it('страница года: вывод прежний, побайтно', () => {
    expect(renderToStaticMarkup(SourceLink({ credit: withUrl, rel: 'noopener noreferrer' }))).toBe(
      renderToStaticMarkup(oldLink(withUrl, 'noopener noreferrer')),
    )
  })

  it('галерея: вывод прежний, побайтно', () => {
    expect(
      renderToStaticMarkup(SourceLink({ credit: withUrl, rel: 'nofollow noopener noreferrer' })),
    ).toBe(renderToStaticMarkup(oldLink(withUrl, 'nofollow noopener noreferrer')))
  })

  it('страница источников: вывод прежний — отличается только порядок атрибутов', () => {
    const before = renderToStaticMarkup(oldLinkSourcesPage(withUrl, 'noreferrer noopener', ' ↗'))
    const after = renderToStaticMarkup(SourceLink({ credit: withUrl, rel: 'noreferrer noopener', suffix: ' ↗' }))
    expect(attrsSorted(after)).toBe(attrsSorted(before))
    // Порядок атрибутов в теге — единственное различие: он не значим.
    expect(before).not.toBe(after)
  })

  it('источник без адреса — подпись текстом, без ссылки', () => {
    expect(renderToStaticMarkup(SourceLink({ credit: withoutUrl, rel: 'noopener noreferrer' }))).toBe(
      'Фотоархив оргкомитета Ярмарки Казанской',
    )
  })
})

describe('показ источника — форма прежняя', () => {
  it('ссылка: адрес, rel и подпись — как были', () => {
    expect(
      renderToStaticMarkup(SourceLink({ credit: withUrl, rel: 'nofollow noopener noreferrer' })),
    ).toBe(
      '<a href="https://vk.com/wall-86517261_108514" rel="nofollow noopener noreferrer" target="_blank">«Первый Малмыжский», ВКонтакте</a>',
    )
  })

  it('ссылка со стрелочкой — как на странице источников', () => {
    expect(
      renderToStaticMarkup(SourceLink({ credit: withUrl, rel: 'noreferrer noopener', suffix: ' ↗' })),
    ).toBe(
      '<a href="https://vk.com/wall-86517261_108514" rel="noreferrer noopener" target="_blank">«Первый Малмыжский», ВКонтакте ↗</a>',
    )
  })
})
