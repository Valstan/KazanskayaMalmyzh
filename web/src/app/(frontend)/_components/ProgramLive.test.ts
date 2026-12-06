import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi, afterEach } from 'vitest'

import { ProgramLive } from './ProgramLive'
import type { FestivalEventItem } from '../../../lib/festivalEvent'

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

const render = (events: FestivalEventItem[]): string =>
  renderToStaticMarkup(React.createElement(ProgramLive, { events }))

const EVENT_REVERSED: FestivalEventItem[] = [
  {
    id: 1,
    title: 'Концерт',
    startDate: '2026-07-25T11:00:00+03:00',
    endDate: '2026-07-25T10:00:00+03:00',
    venue: 'Стадион',
  },
]

// Баннер «Далее» появляется только на клиенте (часы живут в `useNow`), поэтому
// для него нужен модуль с подставленными часами и снятым флагом отмены.
const { NOW } = vi.hoisted(() => ({
  NOW: new Date('2026-07-25T10:00:00+03:00').getTime(),
}))

async function loadLive() {
  vi.resetModules()
  vi.doMock('../../../lib/useNow', () => ({ useNow: () => NOW }))
  vi.doMock('../../../lib/site', () => ({ FEST_CANCELLED: false }))
  const mod = await import('./ProgramLive')
  return (events: FestivalEventItem[]): string =>
    renderToStaticMarkup(React.createElement(mod.ProgramLive, { events }))
}

afterEach(() => {
  vi.doUnmock('../../../lib/useNow')
  vi.doUnmock('../../../lib/site')
})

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

// ── Площадка события: одно правило (промт КАРМАНА #1036) ───────────────────
//
// ⚠️ Баннер «Далее» показывал СЫРОЕ поле `venue`, а список событий под ним —
// нормализованную строку `venueLabelOf` (`lib/venues.ts`): то есть одно и то же
// событие на одной странице называло своё место двумя способами. Площадка из
// одних пробелов в баннере печаталась как «   », а место проведения (при пустой
// площадке) не попадало вовсе — хотя в списке под баннером было видно «Парк».
describe('баннер «Далее»: площадка по общему правилу', () => {
  const NEXT: FestivalEventItem = {
    id: 10,
    title: 'Концерт',
    startDate: '2026-07-25T11:00:00+03:00',
    venue: 'Стадион',
  }

  it('обычная площадка — как была', async () => {
    const renderLive = await loadLive()
    const html = renderLive([NEXT])
    expect(html).toContain('Далее')
    expect(html).toContain('Стадион')
  })

  it('площадка с пробелами по краям — обрезана, как в списке', async () => {
    const renderLive = await loadLive()
    const html = renderLive([{ ...NEXT, venue: '  Стадион  ' }])
    expect(html).toContain('· Стадион')
    expect(html).not.toContain('·   Стадион')
  })

  it('при пустой площадке берётся место проведения — как в списке', async () => {
    const renderLive = await loadLive()
    const html = renderLive([{ ...NEXT, venue: '', location: 'Парк' }])
    expect(html).toContain('· Парк')
  })
})

// ⚠️ Картинка события подбирается по ключевым словам из названия, описания и
// места. Место берётся по общему правилу (`lib/venues.ts` → `venueLabelOf`),
// и подбор не должен измениться: раньше он искал по сырым полям.
describe('картинка события', () => {
  it.each([
    ['Город мастеров', '/decor/guides/crafts.webp'],
    ['Этногород', '/decor/mari-ensemble.jpg'],
    ['Карнавальное шествие', '/decor/oa-03.jpg'],
    ['Концерт «Куштымаш»', '/decor/mari-ensemble.jpg'],
    ['Ночная дискотека', '/decor/fireworks.jpg'],
  ])('%s → %s', (title, src) => {
    const html = render([
      { id: 20, title, startDate: '2026-07-25T09:00:00+03:00', venue: 'Стадион' },
    ])
    expect(html).toContain(`src="${src}"`)
  })

  it('ничего не подошло — заставка программы', () => {
    const html = render([
      { id: 22, title: 'Что-то совсем другое', startDate: '2026-07-25T09:00:00+03:00' },
    ])
    expect(html).toContain('src="/decor/guides/program.webp"')
  })

  it('по месту события тоже подбирается', () => {
    const html = render([
      { id: 21, title: 'Событие', startDate: '2026-07-25T09:00:00+03:00', venue: 'Этнопарк' },
    ])
    expect(html).toContain('src="/decor/mari-ensemble.jpg"')
  })
})
