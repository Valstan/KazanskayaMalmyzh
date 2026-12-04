import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { RUBRIC_LABEL } from '../../../lib/rubrics'

import { RubricBadge } from './RubricBadge'

// Бейдж рубрики — видимый вывод побайтно прежний (промт КАРМАНА #1173).
//
// ⚠️ БЫЛО ДВЕ КОПИИ. Условие «рубрика есть И известна» и сам бейдж были
// написаны руками и в ленте (`PostCardList.tsx`), и на странице материала
// (`news/[slug]/page.tsx`) — побайтно одинаковыми блоками в двух файлах.
//
// Теперь бейдж — один компонент, а правило показа — `lib/rubrics.ts`
// (`rubricLabel`). Ниже — «как было», снятое дословно из прежнего кода, и
// сравнение рендера: видимый вывод обязан совпасть побайтно, а не «похоже на
// тот же».
//
// Рендер серверный — тот же приём, что в `ProfileFacts.test.ts` и
// `ProgramLive.test.ts`.

/** Бейдж — ровно как он был написан руками. */
const legacyBadge = (rubric: string | null | undefined): React.ReactNode =>
  rubric && RUBRIC_LABEL[rubric]
    ? React.createElement('span', { className: 'post-card__rubric' }, RUBRIC_LABEL[rubric])
    : null

const render = (element: React.ReactElement): string => renderToStaticMarkup(element)

const RUBRICS: (string | null | undefined)[] = [
  null,
  undefined,
  '',
  'festival',
  'prep',
  'crafts',
  'culture',
  'history',
  'other',
  'unknown',
]

describe('бейдж рубрики: видимый вывод побайтно прежний', () => {
  it('новый компонент рисует ровно то, что рисовали руками', () => {
    for (const rubric of RUBRICS) {
      const legacy = render(React.createElement(React.Fragment, null, legacyBadge(rubric)))
      const current = render(React.createElement(RubricBadge, { rubric }))
      expect(current, String(rubric)).toBe(legacy)
    }
  })

  it('известная рубрика — бейдж на месте, неизвестная и пустая — молчок', () => {
    expect(render(React.createElement(RubricBadge, { rubric: 'festival' }))).toBe(
      '<span class="post-card__rubric">Праздник</span>',
    )
    expect(render(React.createElement(RubricBadge, { rubric: 'unknown' }))).toBe('')
    expect(render(React.createElement(RubricBadge, { rubric: null }))).toBe('')
  })
})
