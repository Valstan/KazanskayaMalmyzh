import { describe, expect, it, vi } from 'vitest'

import { PUBLISHED_WHERE, publishedWhere, readPublished, type PublishedReader } from './published'

// Читатель published-документов — общий путь для /program, /map, /gallery.
// Проверяем то, что раньше было копией в трёх страницах и что молча ломало
// страницу при упавшей базе.

const readerWith = (docs: unknown[]): PublishedReader => ({
  find: async () => ({ docs }),
})

describe('чтение опубликованного', () => {
  it('отбирает только published и уважает сортировку и предел', async () => {
    const calls: unknown[] = []
    const reader: PublishedReader = {
      find: async (args) => {
        calls.push(args)
        return { docs: [{ id: 1 }] }
      },
    }

    const docs = await readPublished(reader, { collection: 'events', sort: 'startDate', limit: 100 })

    expect(docs).toEqual([{ id: 1 }])
    expect(calls[0]).toEqual({
      collection: 'events',
      where: { _status: { equals: 'published' } },
      sort: 'startDate',
      limit: 100,
    })
  })

  it('без сортировки и предела запрос не раздувается лишним', async () => {
    const calls: unknown[] = []
    const reader: PublishedReader = {
      find: async (args) => {
        calls.push(args)
        return { docs: [] }
      },
    }

    await readPublished(reader, { collection: 'gallery' })

    expect(calls[0]).toEqual({ collection: 'gallery', where: { _status: { equals: 'published' } } })
  })

  it('отказ не роняет страницу, но виден в журнале', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const reader: PublishedReader = {
      find: async () => {
        throw new Error('база недоступна')
      },
    }

    const docs = await readPublished(reader, { collection: 'events' })

    expect(docs).toEqual([])
    expect(warn).toHaveBeenCalledOnce()
    expect(String(warn.mock.calls[0]?.[0])).toContain('events')
    expect(String(warn.mock.calls[0]?.[1])).toContain('база недоступна')
    warn.mockRestore()
  })

  it('пустая база — пустой список, а не отказ', async () => {
    const reader = readerWith([])
    expect(await readPublished(reader, { collection: 'posts' })).toEqual([])
  })

  // ⚠️ Свой отбор ДОБАВЛЯЕТСЯ к правилу published, а не замещает его (разбор
  // #507). Раньше было `where: where ?? PUBLISHED_WHERE`: комментарий обещал
  // «published И ещё что-то», а код отбрасывал правило published целиком — и
  // вызывающий вынужден был дописывать `_status` руками (в `lib/posts.ts` так и
  // было: правило published написано ВТОРЫМ текстом).
  it('свой отбор не отбрасывает правило published', async () => {
    const calls: unknown[] = []
    const reader: PublishedReader = {
      find: async (args) => {
        calls.push(args)
        return { docs: [] }
      },
    }

    await readPublished(reader, { collection: 'posts', where: { slug: { equals: 'zagolovok' } } })

    expect(calls[0]).toEqual({
      collection: 'posts',
      where: {
        and: [{ _status: { equals: 'published' } }, { slug: { equals: 'zagolovok' } }],
      },
    })
  })

  it('правило published — одно на всех: свой отбор добавляется к нему', () => {
    expect(publishedWhere()).toEqual(PUBLISHED_WHERE)
    expect(publishedWhere({ slug: { equals: 'a' } })).toEqual({
      and: [PUBLISHED_WHERE, { slug: { equals: 'a' } }],
    })
  })
})
