import { describe, expect, it } from 'vitest'

import { collapseFacts, type VisitorFactRow } from './profile'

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
