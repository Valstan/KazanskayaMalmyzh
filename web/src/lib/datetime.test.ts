import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import {
  calendarDateExists,
  eventEndMs,
  eventInterval,
  formatMoscowDate,
  formatMoscowTime,
  formatTimeRange,
  parseDateMs,
} from './datetime'
import { callersOf, ruleOffenders, withoutComments } from './testSupport'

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

// ── Интервал события — одна функция (промт КАРМАНА #979) ────────────────────
//
// ⚠️ ЗАЧЕМ. Правило «конец позже начала» применялось к трём местам, но
// НЕ ОДИНАково: карта и разметка применяли его к выводу, а программа — только
// к статусу («идёт сейчас»), а видимый интервал печатала сырым `endDate`.
// Замерено 03.12 рендером программы: событие с началом 11:00 и концом 10:00
// печаталось как «11:00–10:00» — то есть дефект, объявленный закрытым в
// раунде #935, жил там, где человек его читает.
//
// Теперь интервал — одна функция `eventInterval`, а сторож ниже не даёт
// собрать интервал в другом месте.

describe('интервал события', () => {
  it('корректный интервал: начало, окончание и строка', () => {
    const interval = eventInterval('2026-07-25T09:00:00+03:00', '2026-07-25T15:00:00+03:00')
    expect(interval?.start).toBe(Date.parse('2026-07-25T09:00:00+03:00'))
    expect(interval?.end).toBe(Date.parse('2026-07-25T15:00:00+03:00'))
    expect(interval?.time).toBe('09:00–15:00')
  })

  it('конец раньше начала — окончания нет, строка точечная', () => {
    const interval = eventInterval('2026-07-25T11:00:00+03:00', '2026-07-25T10:00:00+03:00')
    expect(interval?.end).toBeNull()
    expect(interval?.time).toBe('11:00')
  })

  it('без окончания — точечное событие', () => {
    const interval = eventInterval('2026-07-25T09:00:00+03:00', null)
    expect(interval?.end).toBeNull()
    expect(interval?.time).toBe('09:00')
  })

  it('нераспознанное начало — интервала нет', () => {
    expect(eventInterval('вчера', '2026-07-25T15:00:00+03:00')).toBeNull()
    expect(eventInterval('', null)).toBeNull()
    expect(eventInterval(null, undefined)).toBeNull()
  })
})

// ── Сторож: интервал собирается в одном месте ───────────────────────────────//
// ⚠️ ЗАЧЕМ СТОРОЖ. Правило применялось к трём местам и разошлось именно
// потому, что вывод интервала можно было собрать в любом из них. Сторож не
// даёт `formatTimeRange` и `eventEndMs` появиться где-то ещё: интервал —
// это `eventInterval`, и всё.
//
// ⚠️ ПРАВИЛО ЧТЕНИЯ — ИЗ ОБЩЕГО МЕСТА (промт КАРМАНА #1292). Раньше проверка
// «кто вызывает функцию» была написана руками здесь и читала исходник ВМЕСТЕ с
// комментариями: то есть упоминание имени в комментарии выглядело как вызов,
// а правило проверяло не факт («здесь вызывают»), а одно написание. Теперь
// вызовы находятся по КОДУ, обход и путь в отчёте — из `lib/testSupport.ts`
// (там же: `callersOf`, `ruleOffenders`).

const SRC_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const DATETIME_OWNER = resolve(SRC_ROOT, 'lib/datetime.ts')

describe('интервал собирается в одном месте', () => {
  it('formatTimeRange вызывается только в общем модуле', () => {
    expect(callersOf(SRC_ROOT, 'formatTimeRange', [DATETIME_OWNER])).toEqual([])
  })

  it('eventEndMs вызывается только в общем модуле', () => {
    expect(callersOf(SRC_ROOT, 'eventEndMs', [DATETIME_OWNER])).toEqual([])
  })

  it('интервал берётся одним вызовом — eventInterval', () => {
    // Программа, карта и разметка — три места, и все три берут общее правило.
    expect(callersOf(SRC_ROOT, 'eventInterval', [DATETIME_OWNER]).sort()).toEqual([
      'app/(frontend)/_components/ProgramLive.tsx',
      'lib/seo.ts',
      'lib/venues.ts',
    ])
  })
})

// ── Обход сторожа: любое написание копии — нарушение ─────────────────────────
//
// Таблица примеров (линза §3, стык 28): правило проверки само проверяется —
// иначе дыра в нём живёт тихо. Раньше правила «кто вызывает» не имели такой
// таблицы, и читались как комментарии — то есть сторож проверял не факт.

describe('обход сторожа: вызов находится по коду, а не по упоминанию', () => {
  it('вызов в коде — вызов', () => {
    expect(callersOf(SRC_ROOT, 'eventInterval', [DATETIME_OWNER]).length).toBeGreaterThan(0)
  })

  it('упоминание в комментарии — не вызов', () => {
    // Тот же код, но вызов спрятан в комментарий: правило его не видит.
    const commented = '// eventInterval(e.startDate, e.endDate)\nconst a = 1'
    expect(/eventInterval\s*\(/.test(withoutComments(commented))).toBe(false)
  })
})


// ── Календарная дата — одна проверка (промт КАРМАНА #979) ───────────────────
//
// ⚠️ ЗАЧЕМ. Проверка «существует ли такая дата» была написана дважды: в
// `lib/site.ts` → `parseFestDate` (дата праздника) и в `lib/ingest.ts` →
// `calendarDateExists` (дата из тела запроса). Копии разъезжаются молча: правило
// есть, а какая из двух сработает — зависит от того, чей файл правили первым.
// Теперь проверка одна, а сторож ниже не даёт ей размножиться снова.

describe('календарная дата', () => {
  it('существующая дата — существует', () => {
    expect(calendarDateExists(2026, 7, 25)).toBe(true)
    expect(calendarDateExists(2026, 2, 28)).toBe(true)
    expect(calendarDateExists(2024, 2, 29)).toBe(true)
  })

  it('несуществующая дата — не существует', () => {
    // 30 февраля: JavaScript разбирает такую дату молча, пересчитав её на 2 марта.
    expect(calendarDateExists(2026, 2, 30)).toBe(false)
    expect(calendarDateExists(2025, 2, 29)).toBe(false)
    expect(calendarDateExists(2026, 13, 1)).toBe(false)
    expect(calendarDateExists(2026, 0, 1)).toBe(false)
    expect(calendarDateExists(2026, 1, 32)).toBe(false)
    expect(calendarDateExists(2026, 1, 0)).toBe(false)
  })

  it('проверка написана в одном месте', () => {
    const offenders = ruleOffenders(
      SRC_ROOT,
      (code) => /getUTCMonth\(\)\s*\+\s*1\s*===/.test(code),
      { allowed: [DATETIME_OWNER] },
    )
    expect(offenders).toEqual([])
  })

  it('проверку календаря зовут и дата праздника, и приёмник', () => {
    expect(callersOf(SRC_ROOT, 'calendarDateExists', [DATETIME_OWNER]).sort()).toEqual([
      'lib/ingest.ts',
      'lib/site.ts',
    ])
  })
})

// ── Обход сторожа: проверка календарной даты написана в одном месте ─────────
//
// Таблица примеров (линза §3, стык 28): правило проверки само проверяется.

describe('обход сторожа: проверка календарной даты — одна', () => {
  it.each([
    ['const m = probe.getUTCMonth() + 1 === month', true],
    ['const m = probe.getUTCMonth()+1===month', true],
    ['const m = probe.getUTCMonth() + 1', false],
    ['const m = parsed.getUTCMonth() + 1', false],
    ['// const m = probe.getUTCMonth() + 1 === month', false],
  ])('написание %s → нарушение: %s', (snippet, expected) => {
    const detected = /getUTCMonth\(\)\s*\+\s*1\s*===/.test(withoutComments(snippet))
    expect(detected).toBe(expected)
  })
})
