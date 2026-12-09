import { describe, expect, it } from 'vitest'

import { galleryStories, storyRefCount, uniqueCredits } from './galleryPhotos'
import { GALLERY_ATTRIBUTION } from './site'

describe('галерея историями', () => {
  const stories = galleryStories()

  it('каждая ссылка на фото летописи разрешилась — ни один кадр не потерян молча', () => {
    const resolved = stories.reduce((n, s) => n + s.photos.length, 0)
    expect(resolved).toBe(storyRefCount())
  })
  it('у каждой истории есть кадры и у каждого кадра — атрибуция', () => {
    for (const s of stories) {
      expect(s.photos.length).toBeGreaterThan(0)
      for (const p of s.photos) {
        expect(p.src).toMatch(/^\/(decor|years)\/.+\.jpg$/)
        expect(p.credit.label).toBeTruthy()
      }
    }
  })

  it('один и тот же кадр не попадает в две истории', () => {
    const all = stories.flatMap((s) => s.photos.map((p) => p.src))
    expect(new Set(all).size).toBe(all.length)
  })
})

// ── Атрибуция: ссылка ведёт на СВОЙ источник (разбор #538) ───────────────────
//
// ⚠️ ЧТО БЫЛО (замер 02.12 по данным реестра `lib/years.ts`): источники
// схлопывались по ПОДПИСИ, а подпись у постов одного паблика одна и та же
// («РЦКД Малмыж, ВКонтакте», «Первый Малмыжский», ВКонтакте). Схлопывание
// оставляло URL первого найденного поста — и кадры из других постов уезжали к
// чужому источнику. Замерено: 12 из 26 снимков галереи вели не на свой пост.
//
// Ссылка — единственный ключ источника: подпись называет паблик, а не публикацию.

describe('атрибуция фотографий', () => {
  const stories = galleryStories()

  it('у каждого снимка истории есть ссылка на ЕГО источник', () => {
    const wrong: string[] = []
    for (const s of stories) {
      const urls = uniqueCredits(s.photos).map((c) => c.url)
      for (const p of s.photos) {
        if (p.credit.url && !urls.includes(p.credit.url)) {
          wrong.push(`${p.src} → ведёт на ${p.credit.url}, а в строке источников его нет`)
        }
      }
    }
    expect(wrong).toEqual([])
  })

  it('посты одного паблика не схлопываются: подпись одна, публикации разные', () => {
    const credits = uniqueCredits([
      { credit: { label: 'РЦКД Малмыж, ВКонтакте', url: 'https://vk.com/wall-217788511_4081' } },
      { credit: { label: 'РЦКД Малмыж, ВКонтакте', url: 'https://vk.com/wall-217788511_745' } },
    ])
    expect(credits.map((c) => c.url)).toEqual([
      'https://vk.com/wall-217788511_4081',
      'https://vk.com/wall-217788511_745',
    ])
  })

  it('один и тот же пост дважды в список не попадает', () => {
    const credits = uniqueCredits([
      { credit: { label: 'Первый Малмыжский, ВКонтакте', url: 'https://vk.com/wall-86517261_108514' } },
      { credit: { label: 'Первый Малмыжский, ВКонтакте', url: 'https://vk.com/wall-86517261_108514' } },
    ])
    expect(credits).toHaveLength(1)
  })

  it('фотоархив оргкомитета (без ссылки) не дублируется', () => {
    const credits = uniqueCredits([
      { credit: { label: GALLERY_ATTRIBUTION, url: null } },
      { credit: { label: GALLERY_ATTRIBUTION, url: null } },
    ])
    expect(credits).toEqual([{ label: GALLERY_ATTRIBUTION, url: null }])
  })
})

// ── Побайтная сверка: видимый вывод прежний ────────────────────────────────────
//
// ⚠️ ЗАЧЕМ (промт КАРМАНА #1448, замер 09.12). Правка раунда взяла имя файла
// архива из списка владельца (`OwnDecorFile`) вместо рукописной строки с
// приведением типа. Видимый вывод при этом НЕ меняется — и это проверяется
// здесь, а не на глаз: адреса кадров — те же самые строки, что собирал прежний
// код (`decorPath(`${ref.oa}.jpg`)`).
//
// ⚠️ ЧТО ЗАЩИЩАЕТ. Правка адреса — это правка ВИДИМОГО ВЫВОДА (путь к
// картинке на живой странице). Если адрес поедет, страница покажет другую
// картинку или битую, и ни сборка, ни сторож это не поймают: адрес — это
// строка, а не ошибка типа. Поэтому «вывод прежний» — проверяемое утверждение,
// а не обещание.
const OLD_GALLERY: Record<string, string[]> = {
  shestvie: [
    '/decor/oa-03.jpg',
    '/years/y2025-1.jpg',
    '/years/y2025-2.jpg',
    '/years/y2023-1.jpg',
    '/years/y2022-1.jpg',
    '/years/y2022-2.jpg',
    '/years/y2016-1.jpg',
    '/years/y2015-1.jpg',
    '/years/y2015-2.jpg',
    '/years/y2011-2.jpg',
    '/years/y2010-1.jpg',
    '/years/y2010-2.jpg',
  ],
  scena: [
    '/decor/oa-05.jpg',
    '/decor/oa-07.jpg',
    '/decor/oa-04.jpg',
    '/decor/oa-06.jpg',
    '/decor/oa-13.jpg',
    '/years/y2016-2.jpg',
    '/years/y2011-1.jpg',
  ],
  mastera: ['/years/y2013-1.jpg', '/years/y2019-1.jpg', '/years/y2019-2.jpg', '/years/y2013-2.jpg'],
  nagrady: ['/decor/oa-12.jpg', '/decor/oa-09.jpg', '/years/y2023-2.jpg'],
}

describe('видимый вывод галереи — прежний, побайтно', () => {
  it('адреса кадров — те же строки, что собирал прежний код', () => {
    const bySlug = Object.fromEntries(
      galleryStories().map((s) => [s.slug, s.photos.map((p) => p.src)]),
    )
    expect(Object.keys(bySlug).sort()).toEqual(Object.keys(OLD_GALLERY).sort())
    for (const [slug, oldSrcs] of Object.entries(OLD_GALLERY)) {
      expect(bySlug[slug], `история «${slug}»`).toEqual(oldSrcs)
    }
  })
})
