import { describe, expect, it } from 'vitest'

import { populatePublishedAt } from './populatePublishedAt'

// Хук ставит дату публикации. Проверяем ровно то, что ломало ленту: частичное
// обновление записи (поля `publishedAt` в данных нет) не должно переписывать
// дату публикации уже существующей новости.
//
// Почему это важно: лента новостей сортируется по `-publishedAt`
// (`lib/posts.ts`), поэтому сброс даты на «сейчас» поднимает старую новость на
// верх ленты. Путь не гипотетический: приёмник ВК (`lib/ingest.ts`) кладёт
// `publishedAt: undefined`, если дата не пришла, — повторная доставка того же
// поста обнуляла дату публикации.

// Тип аргументов намеренно узкий: у Payload'овского хука их много, а здесь
// нужны только эти четыре.
type HookArgs = {
  data: Record<string, unknown>
  operation: 'create' | 'update'
  originalDoc?: { publishedAt?: string | null } | null
  req: { data?: Record<string, unknown> | null }
}

const run = (args: HookArgs): Record<string, unknown> =>
  (populatePublishedAt as unknown as (a: HookArgs) => Record<string, unknown>)(args)

const OLD = '2026-11-01T09:00:00.000Z'

describe('дата публикации ставится один раз', () => {
  it('при создании проставляется, если даты не прислали', () => {
    const out = run({ data: { title: 'Новость' }, operation: 'create', req: { data: { title: 'Новость' } } })
    expect(out.publishedAt).toBeInstanceOf(Date)
  })

  it('при создании не затирает присланную дату', () => {
    const out = run({
      data: { title: 'Новость', publishedAt: OLD },
      operation: 'create',
      req: { data: { title: 'Новость', publishedAt: OLD } },
    })
    expect(out.publishedAt).toBe(OLD)
  })

  it('при частичной правке дата публикации НЕ переписывается', () => {
    // Правка заголовка: publishedAt в данных нет — как при PATCH без поля.
    const out = run({
      data: { title: 'Исправленный заголовок' },
      operation: 'update',
      originalDoc: { publishedAt: OLD },
      req: { data: { title: 'Исправленный заголовок' } },
    })
    expect(out.publishedAt).toBeUndefined()
    expect(out.title).toBe('Исправленный заголовок')
  })

  it('при правке записи без даты публикации — дата появляется', () => {
    const out = run({
      data: { title: 'Пост без даты' },
      operation: 'update',
      originalDoc: { publishedAt: null },
      req: { data: { title: 'Пост без даты' } },
    })
    expect(out.publishedAt).toBeInstanceOf(Date)
  })

  it('при правке с присланной датой — берётся присланная', () => {
    const out = run({
      data: { title: 'Пост', publishedAt: OLD },
      operation: 'update',
      originalDoc: { publishedAt: null },
      req: { data: { title: 'Пост', publishedAt: OLD } },
    })
    expect(out.publishedAt).toBe(OLD)
  })
})
