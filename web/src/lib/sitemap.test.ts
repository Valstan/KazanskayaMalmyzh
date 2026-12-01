// Приёмка честного lastmod: даты из БД попадают в свои пути, остальным —
// никакого lastmod (не «сейчас»). Красный контроль: naive-вариант,
// ставящий `new Date()` всем, этот тест проваливает построением.
//
// ⚠️ /map — единственная страница с ДВУМЯ источниками (афиша + глобал карты),
// поэтому её lastmod — позднейшая из двух дат, а не только дата событий
// (разбор #498: правка глобала меняла страницу, а дата молчала).
import { describe, expect, it } from 'vitest'

import { entryForPath, latestOf } from './sitemap'

const DATES = { events: new Date('2026-09-30T10:00:00.000Z'), posts: null, map: null }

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
    expect(entryForPath('/news', { events: null, posts, map: null }).lastModified).toEqual(posts)
  })

  it('страницы на коде — без lastmod', () => {
    for (const path of ['/', '/history', '/years', '/years/2024', '/gallery', '/privacy']) {
      expect(entryForPath(path, DATES).lastModified).toBeUndefined()
    }
  })

  it('частота и приоритет как раньше', () => {
    expect(entryForPath('/', DATES)).toMatchObject({ changeFrequency: 'daily', priority: 1 })
    expect(entryForPath('/program', DATES)).toMatchObject({ changeFrequency: 'daily', priority: 0.7 })
    expect(entryForPath('/map', DATES)).toMatchObject({ changeFrequency: 'weekly', priority: 0.7 })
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
})
