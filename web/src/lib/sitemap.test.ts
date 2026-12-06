// Приёмка честного lastmod: даты из БД попадают в свои пути, остальным —
// никакого lastmod (не «сейчас»). Красный контроль: naive-вариант,
// ставящий `new Date()` всем, этот тест проваливает построением.
//
// ⚠️ /map — единственная страница с ДВУМЯ источниками (афиша + глобал карты),
// поэтому её lastmod — позднейшая из двух дат, а не только дата событий
// (разбор #498: правка глобала меняла страницу, а дата молчала).
//
// ⚠️ /gallery — та же болезнь, только с одной коллекцией (разбор #1036:
// правка альбома меняла страницу, а lastmod молчал — ровно то, что чинили
// для /map в #832, но для галереи забыли).
import { describe, expect, it } from 'vitest'

import { entryForPath, latestOf } from './sitemap'

const DATES = {
  events: new Date('2026-09-30T10:00:00.000Z'),
  posts: null,
  map: null,
  gallery: null,
}

describe('entryForPath', () => {
  it('/program несёт дату событий', () => {
    expect(entryForPath('/program', DATES).lastModified).toEqual(DATES.events)
  })

  it('/map несёт дату событий, если глобал карты не менялся', () => {
    expect(entryForPath('/map', DATES).lastModified).toEqual(DATES.events)
  })

  it('/map несёт дату глобала, если он менялся позже афиши', () => {
    const map = new Date('2026-10-05T10:00:00.000Z')
    expect(entryForPath('/map', { ...DATES, map }).lastModified).toEqual(map)
  })

  it('/map несёт дату афиши, если она менялась позже глобала', () => {
    const map = new Date('2026-09-01T10:00:00.000Z')
    expect(entryForPath('/map', { ...DATES, map }).lastModified).toEqual(DATES.events)
  })

  it('/news без новостей — без lastmod, а не с «сейчас»', () => {
    expect(entryForPath('/news', DATES).lastModified).toBeUndefined()
  })

  it('/news с новостями несёт дату постов', () => {
    const posts = new Date('2026-10-01T10:00:00.000Z')
    expect(entryForPath('/news', { events: null, posts, map: null, gallery: null }).lastModified).toEqual(posts)
  })

  // ⚠️ Правка альбома меняет страницу /gallery — и lastmod обязан это видеть.
  it('/gallery несёт дату альбомов', () => {
    const gallery = new Date('2026-10-02T10:00:00.000Z')
    expect(entryForPath('/gallery', { ...DATES, gallery }).lastModified).toEqual(gallery)
  })

  it('/gallery без альбомов — без lastmod, а не с «сейчас»', () => {
    expect(entryForPath('/gallery', DATES).lastModified).toBeUndefined()
  })

  it('страницы на коде — без lastmod', () => {
    // /gallery здесь НЕТ: она читает базу (коллекция `gallery`), а не код.
    for (const path of ['/', '/history', '/years', '/years/2024', '/privacy']) {
      expect(entryForPath(path, DATES).lastModified).toBeUndefined()
    }
  })

  it('частота и приоритет как раньше', () => {
    expect(entryForPath('/', DATES)).toMatchObject({ changeFrequency: 'daily', priority: 1 })
    expect(entryForPath('/program', DATES)).toMatchObject({ changeFrequency: 'daily', priority: 0.7 })
    expect(entryForPath('/map', DATES)).toMatchObject({ changeFrequency: 'weekly', priority: 0.7 })
    expect(entryForPath('/gallery', DATES)).toMatchObject({ changeFrequency: 'weekly', priority: 0.7 })
  })
})

describe('latestOf', () => {
  it('позднейшая из дат; null — даты нет', () => {
    const a = new Date('2026-01-01T00:00:00.000Z')
    const b = new Date('2026-02-01T00:00:00.000Z')
    expect(latestOf(a, b)).toEqual(b)
    expect(latestOf(b, a)).toEqual(b)
    expect(latestOf(a, null)).toEqual(a)
    expect(latestOf(null, a)).toEqual(a)
    expect(latestOf(null, null)).toBeNull()
  })

  // ⚠️ «Некорректная дата» (`new Date('мусор')`) — это ОБЪЕКТ Date, у которого
  // getTime() → NaN. Сравнение `NaN >= NaN` — это false, то есть раньше такая
  // дата МОЛЧА ПРОИГРЫВАЛА настоящей: карта отдавала дату другого раздела
  // вместо «даты нет». Теперь негодная дата — это её отсутствие
  // (промт КАРМАНА #1411).
  it('некорректная дата — это её отсутствие, а не «проигравшая» дата', () => {
    const broken = new Date('вчера')
    const real = new Date('2026-02-01T00:00:00.000Z')
    expect(broken instanceof Date).toBe(true)
    expect(latestOf(broken, real)).toEqual(real)
    expect(latestOf(real, broken)).toEqual(real)
    expect(latestOf(broken, null)).toBeNull()
    expect(latestOf(null, broken)).toBeNull()
    expect(latestOf(broken, broken)).toBeNull()
  })
})
