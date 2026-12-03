import { describe, expect, it } from 'vitest'

import { eventEndMs, formatMoscowDate, formatMoscowTime, formatTimeRange, parseDateMs } from './datetime'

// Правило «часы праздника — московские» теперь одно: раньше копия форматтера
// стояла и в `lib/venues.ts` (карта), и в `ProgramLive.tsx` (программа). Тест
// держит формат: смена опций ломает афишу тихо — время просто становится
// другим, и заметить это можно только глазами на странице.

const UTC_9 = Date.parse('2026-07-25T06:00:00Z')
const UTC_15 = Date.parse('2026-07-25T12:00:00Z')

describe('время по Москве', () => {
  it('часы и минуты — по московскому времени', () => {
    expect(formatMoscowTime(new Date(UTC_9))).toBe('09:00')
  })

  it('время берётся по Москве, а не по времени машины', () => {
    // 22:30 UTC — это уже следующие сутки в Малмыже.
    expect(formatMoscowTime(new Date('2026-07-25T22:30:00Z'))).toBe('01:30')
    expect(formatMoscowDate(new Date('2026-07-25T22:30:00Z'))).toBe('26 июля 2026 г.')
  })

  it('дата — день, месяц, год', () => {
    expect(formatMoscowDate(new Date(UTC_9))).toBe('25 июля 2026 г.')
  })

  it('интервал — с коротким тире, как в афише', () => {
    expect(formatTimeRange(UTC_9, UTC_15)).toBe('09:00–15:00')
  })

  it('точечное событие — без интервала', () => {
    expect(formatTimeRange(UTC_9, null)).toBe('09:00')
  })
})

describe('разбор даты', () => {
  it('разбирает дату с часовым поясом', () => {
    expect(parseDateMs('2026-07-25T09:00:00+03:00')).toBe(Date.parse('2026-07-25T09:00:00+03:00'))
  })

  // Правило одно: пустое и неразбираемое — это ОТСУТСТВИЕ даты, а не «нулевое
  // время». Раньше разбор был написан дважды (карта и программа), и одна из
  // копий не проверяла пустое значение.
  it('пустое и неразбираемое — отсутствие даты', () => {
    expect(parseDateMs('')).toBeNull()
    expect(parseDateMs(null)).toBeNull()
    expect(parseDateMs(undefined)).toBeNull()
    expect(parseDateMs('вчера')).toBeNull()
  })
})

// ── Окончание события: конец позже начала (промт КАРМАНА #935) ───────────────
//
// ⚠️ ЗАЧЕМ. В админке поле `endDate` не проверяется против `startDate`
// (`collections/Events.ts` — у `endDate` нет `validate`), и редактор может
// сохранить конец раньше начала. Правило одно на программу, карту и разметку:
// конец раньше начала — это не окончание, а его отсутствие.

describe('окончание события', () => {
  const start = Date.parse('2026-07-25T09:00:00+03:00')

  it('конец позже начала — окончание есть', () => {
    expect(eventEndMs(start, Date.parse('2026-07-25T15:00:00+03:00'))).toBe(
      Date.parse('2026-07-25T15:00:00+03:00'),
    )
  })

  it('конец раньше начала — окончания нет (иначе «11:00–10:00»)', () => {
    expect(eventEndMs(start, Date.parse('2026-07-25T08:00:00+03:00'))).toBeNull()
  })

  it('окончания нет — окончания нет', () => {
    expect(eventEndMs(start, null)).toBeNull()
    expect(eventEndMs(null, start)).toBeNull()
    expect(eventEndMs(null, null)).toBeNull()
  })

  it('интервал с перевёрнутым концом печатается как точечное событие', () => {
    expect(formatTimeRange(start, eventEndMs(start, Date.parse('2026-07-25T08:00:00+03:00')))).toBe(
      '09:00',
    )
  })

  it('корректный интервал не меняется', () => {
    const end = Date.parse('2026-07-25T15:00:00+03:00')
    expect(formatTimeRange(start, eventEndMs(start, end))).toBe('09:00–15:00')
  })
})
