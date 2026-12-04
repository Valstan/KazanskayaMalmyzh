import React from 'react'

import { rubricLabel } from '../../../lib/rubrics'

// Бейдж рубрики новости — ОДНА разметка на ленту и страницу материала.
//
// ⚠️ БЫЛО ДВЕ КОПИИ (промт КАРМАНА #1173, замер 04.12). Условие «рубрика есть
// И известна» и сам бейдж были написаны руками и в ленте
// (`_components/PostCardList.tsx`), и на странице материала
// (`news/[slug]/page.tsx`) — побайтно одинаковыми блоками в двух файлах.
// Правка одного места оставляла второе старое.
//
// Правило «показывать или молчать» — в `lib/rubrics.ts` → `rubricLabel`;
// здесь — только разметка.
//
// Рендер прежний: тот же элемент, тот же класс, тот же текст.
export function RubricBadge({ rubric }: { rubric?: string | null }) {
  const label = rubricLabel(rubric)
  if (!label) return null
  return <span className="post-card__rubric">{label}</span>
}
