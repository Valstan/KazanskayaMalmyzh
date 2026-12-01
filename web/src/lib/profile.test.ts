import { describe, expect, it } from 'vitest'

import {
  collapseFacts,
  deleteProfileOutcome,
  touchVisitor,
  type VisitorFactRow,
  type VisitorRow,
  type VisitorStore,
} from './profile'

// Факт жителя — одна строка. В БД этого не гарантирует ничто: у
// `visitor-facts` нет уникального ограничения на пару (`esaSub`, `factKey`),
// поэтому параллельные записи одного вопроса оставляют дубли. Код обязан
// вести себя так, чтобы дубль не дошёл до человека.

const row = (id: number, factKey: string, updatedAt?: string): VisitorFactRow => ({
  id,
  esaSub: 'sub-1',
  factKey,
  value: 'veteran',
  source: 'self',
  verifiedAt: null,
  ...(updatedAt ? { updatedAt } : {}),
})

describe('collapseFacts — один факт, одна строка', () => {
  it('обычный набор не меняется', () => {
    const rows = [row(1, 'benefit_category'), row(2, 'children_count')]
    expect(collapseFacts(rows)).toHaveLength(2)
  })

  it('дубли одного вопроса сворачиваются в одну строку', () => {
    const rows = [
      row(1, 'benefit_category', '2026-11-01T09:00:00.000Z'),
      row(2, 'benefit_category', '2026-11-02T09:00:00.000Z'),
    ]
    const collapsed = collapseFacts(rows)
    expect(collapsed).toHaveLength(1)
  })

  it('побеждает свежайшая строка', () => {
    const rows = [
      row(1, 'benefit_category', '2026-11-01T09:00:00.000Z'),
      row(2, 'benefit_category', '2026-11-02T09:00:00.000Z'),
      row(3, 'benefit_category', '2026-10-31T09:00:00.000Z'),
    ]
    const collapsed = collapseFacts(rows)
    expect(collapsed).toHaveLength(1)
    expect(collapsed[0]!.id).toBe(2)
  })

  it('без updatedAt остаётся первая строка — порядок не должен зависеть от часов', () => {
    const rows = [row(7, 'benefit_category'), row(8, 'benefit_category')]
    const collapsed = collapseFacts(rows)
    expect(collapsed).toHaveLength(1)
    expect(collapsed[0]!.id).toBe(7)
  })

  it('разные вопросы не сливаются', () => {
    const rows = [
      row(1, 'benefit_category', '2026-11-01T09:00:00.000Z'),
      row(2, 'benefit_category', '2026-11-02T09:00:00.000Z'),
      row(3, 'children_count', '2026-11-01T09:00:00.000Z'),
    ]
    const collapsed = collapseFacts(rows)
    expect(collapsed).toHaveLength(2)
    expect(collapsed.map((r) => r.factKey).sort()).toEqual(['benefit_category', 'children_count'])
  })
})

// ── Запись посетителя при входе ─────────────────────────────────────────────
//
// `visitors.esaSub` уникален, а запись создаёт сервер в момент обмена кода на
// токен. Два параллельных входа одного жителя оба вставляют строку, вторую
// отвергает уникальный индекс — и вход заканчивается «auth=failed», хотя
// токен был верный.

type FakeStoreScript = {
  /** Что возвращает каждый вызов `find` по порядку. */
  finds: VisitorRow[][]
  /** Отказ вставки (уникальный индекс, упавшая база). */
  createError?: Error
}

const fakeStore = (script: FakeStoreScript) => {
  const calls = { find: 0, create: 0, update: 0 }
  const updates: { id: string | number; lastSeenAt: string }[] = []
  const store: VisitorStore = {
    find: async () => {
      const docs = script.finds[Math.min(calls.find, script.finds.length - 1)] ?? []
      calls.find += 1
      return { docs }
    },
    create: async () => {
      calls.create += 1
      if (script.createError) throw script.createError
      return { id: 99 }
    },
    update: async (args) => {
      calls.update += 1
      updates.push({ id: args.id, lastSeenAt: args.data.lastSeenAt })
      return {}
    },
  }
  return { store, calls, updates }
}

describe('touchVisitor — запись посетителя при входе', () => {
  const now = '2026-12-01T10:00:00.000Z'

  it('первый вход — строка создаётся', async () => {
    const { store, calls } = fakeStore({ finds: [[]] })

    await touchVisitor(store, 'sub-1', now)

    expect(calls.create).toBe(1)
    expect(calls.update).toBe(0)
  })

  it('повторный вход — обновляется «последний вход», строка не плодится', async () => {
    const { store, calls, updates } = fakeStore({ finds: [[{ id: 5 }]] })

    await touchVisitor(store, 'sub-1', now)

    expect(calls.create).toBe(0)
    expect(calls.update).toBe(1)
    expect(updates[0]).toEqual({ id: 5, lastSeenAt: now })
  })

  it('гонка двух входов: отказ по уникальному индексу — не поломка входа', async () => {
    // Первая вставка отвергнута индексом, потому что параллельный вход уже
    // создал строку. Вход при этом честный — он не должен заканчиваться
    // «auth=failed».
    const { store, calls, updates } = fakeStore({
      finds: [[], [{ id: 7 }]],
      createError: new Error('duplicate key value violates unique constraint'),
    })

    await expect(touchVisitor(store, 'sub-1', now)).resolves.toBeUndefined()

    expect(calls.create).toBe(1)
    expect(calls.update).toBe(1)
    expect(updates[0]).toEqual({ id: 7, lastSeenAt: now })
  })

  it('настоящий отказ (упала база) — наружу, а не молча', async () => {
    const { store, calls } = fakeStore({
      finds: [[], []],
      createError: new Error('connection refused'),
    })

    await expect(touchVisitor(store, 'sub-1', now)).rejects.toThrow('connection refused')
    expect(calls.update).toBe(0)
  })
})

describe('deleteProfileOutcome — отказ не должен выглядеть как успех', () => {
  it('200 — профиль удалён', () => {
    expect(deleteProfileOutcome(200)).toEqual({ deleted: true })
  })

  it('401 — сессия закончилась, об этом и говорим', () => {
    const outcome = deleteProfileOutcome(401)
    expect(outcome.deleted).toBe(false)
    if (!outcome.deleted) expect(outcome.error).toMatch(/сесси/i)
  })

  it('500 — не получилось, и это видно', () => {
    const outcome = deleteProfileOutcome(500)
    expect(outcome.deleted).toBe(false)
    if (!outcome.deleted) expect(outcome.error.length).toBeGreaterThan(0)
  })
})
