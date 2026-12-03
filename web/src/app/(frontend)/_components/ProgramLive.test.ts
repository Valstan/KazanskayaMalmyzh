import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { ProgramLive, type ProgramEvent } from './ProgramLive'

// Видимый вывод программы — проверяем на рендере, а не на копии правила.
//
// ⚠️ ЗАЧЕМ РЕНДЕР (промт КАРМАНА #979, замер 03.12).
//
// Правило «конец события позже начала — иначе окончания нет» живёт в
// `lib/datetime.ts` → `eventEndMs` и применяется в трёх местах: карта
// (`lib/venues.ts` → `groupByVenue`), разметка (`lib/seo.ts` →
// `festivalJsonLd`) и программа (`_components/ProgramLive.tsx`).
//
// В раунде #935 правило дошло до программы ТОЛЬКО до статуса («идёт сейчас»),
// а ВИДИМЫЙ интервал в списке событий печатался сырым `endDate`. То есть
// событие с концом раньше начала показывалось на программе как «11:00–10:00» —
// ровно тот дефект, который #935 объявил закрытым.
//
// Почему это не поймали тесты: у правила не было проверки на видимом выводе
// программы. Карту проверял `venues.test.ts`, разметку — `seo.test.ts`, а
// программу — никто: она клиентский компонент, и её просто не рендерили.
// Теперь рендерим — и видимый текст под нами.
//
// Рендер серверный: `useNow` отдаёт серверный снимок `null` (см. `lib/useNow.ts`),
// то есть бейджи live/next не появляются, а список событий печатается как есть.

const render = (events: ProgramEvent[]): string =>
  renderToStaticMarkup(React.createElement(ProgramLive, { events }))

const EVENT_REVERSED: ProgramEvent[] = [
  {
    id: 1,
    title: 'Концерт',
    startDate: '2026-07-25T11:00:00+03:00',
    endDate: '2026-07-25T10:00:00+03:00',
    venue: 'Стадион',
  },
]

describe('интервал события в программе', () => {
  // ⚠️ БЫЛО: «11:00–10:00» — конец раньше начала, и человек это читал.
  it('конец раньше начала не печатается перевёрнутым интервалом', () => {
    const html = render(EVENT_REVERSED)
    expect(html).not.toContain('11:00–10:00')
    expect(html).toContain('11:00')
  })

  it('корректный интервал печатается как прежде', () => {
    const html = render([
      {
        id: 2,
        title: 'Город мастеров',
        startDate: '2026-07-25T09:00:00+03:00',
        endDate: '2026-07-25T15:00:00+03:00',
        venue: 'Городской парк',
      },
    ])
    expect(html).toContain('09:00–15:00')
  })

  it('событие без окончания — точечное, как прежде', () => {
    const html = render([
      { id: 3, title: 'Открытие', startDate: '2026-07-25T09:00:00+03:00', venue: 'Стадион' },
    ])
    expect(html).toContain('09:00')
    expect(html).not.toContain('09:00–')
  })
})

describe('строка «где» в программе', () => {
  // ⚠️ БЫЛО: площадка из одних пробелов проходила проверку «показать строку
  // где» (`e.venue || e.location` — это проверка СЫРОГО значения), а сама
  // строка считалась по НОРМАЛИЗОВАННЫМ частям и получалась пустой. То есть на
  // странице появлялся пустой блок `<div class="where"></div>` — ни текста, ни
  // смысла, а место в вёрстке занято.
  it('площадка из одних пробелов не даёт пустого блока «где»', () => {
    const html = render([
      { id: 4, title: 'Открытие', startDate: '2026-07-25T09:00:00+03:00', venue: '   ' },
    ])
    expect(html).not.toContain('class="where"')
  })

  it('обычная площадка по-прежнему показывается', () => {
    const html = render([
      { id: 5, title: 'Открытие', startDate: '2026-07-25T09:00:00+03:00', venue: 'Стадион' },
    ])
    expect(html).toContain('class="where"')
    expect(html).toContain('Стадион')
  })
})
