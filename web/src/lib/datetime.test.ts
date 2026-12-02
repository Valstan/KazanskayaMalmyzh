import { describe, expect, it } from 'vitest'

import { formatMoscowDate, formatMoscowTime, formatTimeRange, parseDateMs } from './datetime'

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
