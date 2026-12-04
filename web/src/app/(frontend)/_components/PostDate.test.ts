import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { formatMoscowDate } from '../../../lib/datetime'

import { PostDate } from './PostDate'

// Дата материала — видимый вывод побайтно прежний (промт КАРМАНА #1188).
//
// ⚠️ БЫЛО ДВЕ КОПИИ. Строка даты была написана руками и в ленте
// (`PostCardList.tsx`), и на странице материала (`news/[slug]/page.tsx`) —
// побайтно одинаковыми блоками в двух файлах.
//
// Теперь дата — один компонент, а разбор даты — общий (`lib/datetime.ts` →
// `parseDateMs`). Ниже — «как было», снятое дословно из прежнего кода, и
// сравнение рендера: видимый вывод обязан совпасть побайтно, а не «похоже на
// тот же».
//
// Рендер серверный — тот же приём, что в `RubricBadge.test.ts`,
// `ProfileFacts.test.ts` и `ProgramLive.test.ts`.

/** Дата — ровно как она была написана руками. */
const legacyDate = (date: string | null | undefined): React.ReactNode =>
  date
    ? React.createElement('time', { dateTime: date }, formatMoscowDate(new Date(date)))
    : null

const render = (element: React.ReactElement): string => renderToStaticMarkup(element)

const DATES: (string | null | undefined)[] = [
  null,
  undefined,
  '',
  '2026-07-25',
  '2026-07-25T09:00:00.000Z',
  '2026-07-25T09:00:00+03:00',
  '2026-07-25T12:30:00+03:00',
]

describe('дата материала: видимый вывод побайтно прежний', () => {
  it('новый компонент рисует ровно то, что рисовали руками', () => {
    for (const date of DATES) {
      const legacy = render(React.createElement(React.Fragment, null, legacyDate(date)))
      const current = render(React.createElement(PostDate, { date }))
      expect(current, String(date)).toBe(legacy)
    }
  })

  it('дата выводится по московскому времени, атрибут dateTime — как прислали', () => {
    expect(render(React.createElement(PostDate, { date: '2026-07-25T09:00:00+03:00' }))).toBe(
      '<time dateTime="2026-07-25T09:00:00+03:00">25 июля 2026 г.</time>',
    )
  })

  // ⚠️ НЕРАЗБИРАЕМАЯ ДАТА — ОТСУТСТВИЕ ДАТЫ, А НЕ ПАДЕНИЕ СТРАНИЦЫ (замер
  // 04.12): `Intl.DateTimeFormat.format()` на «некорректной дате» бросает
  // `RangeError: Invalid time value`, то есть один испорченный `date` в записи
  // ронял бы всю ленту `/news` и страницу материала.
  it('неразбираемая дата — тишина, а не падение', () => {
    expect(render(React.createElement(PostDate, { date: 'не дата' }))).toBe('')
    expect(render(React.createElement(PostDate, { date: '' }))).toBe('')
    expect(render(React.createElement(PostDate, { date: null }))).toBe('')
  })
})
