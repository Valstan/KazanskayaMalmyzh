import { describe, expect, it } from 'vitest'

import { FestivalMap } from '../globals/FestivalMap'
import { MAP_POINT_OPTIONS, MAP_POINT_TYPES, mapPointPublicLabel } from './mapPoints'

// Типы объектов карты — один источник.
//
// ⚠️ ЧТО ЗДЕСЯ ЛОВИМ (промт КАРМАНА #887): список типов был продублирован в
// селекте админки (`globals/FestivalMap.ts`) и в подписях публичной карты
// (`app/(frontend)/map/page.tsx`). Расхождение копий было МОЛЧАЛИВЫМ: новый
// тип, добавленный в админке, на публичной карте оставался без подписи — то
// есть это выглядело как «просто не подписали», а не как поломка.

const typeFieldOptions = (): { label: string; value: string }[] | undefined => {
  const fields = FestivalMap.fields as unknown as {
    name?: string
    fields?: { name?: string; options?: { label: string; value: string }[] }[]
  }[]
  const points = fields.find((field) => field.name === 'points')
  const type = points?.fields?.find((field) => field.name === 'type')
  return type?.options
}

describe('типы объектов карты', () => {
  it('селект в админке — из общего источника', () => {
    expect(typeFieldOptions()).toEqual(MAP_POINT_OPTIONS)
  })

  it('каждому типу — подпись на публичной карте', () => {
    for (const type of MAP_POINT_TYPES) {
      expect(mapPointPublicLabel(type.value)).toBe(type.publicLabel)
    }
  })

  it('«Другое» — без подписи, как было', () => {
    expect(mapPointPublicLabel('other')).toBe('')
  })

  it('неизвестный тип — без подписи, как было', () => {
    expect(mapPointPublicLabel('неизвестно')).toBe('')
  })
})
