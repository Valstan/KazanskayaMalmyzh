import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { Posts } from '../collections/Posts'

import { RUBRIC_LABEL, RUBRIC_OPTIONS, RUBRIC_VALUES, RUBRICS } from './rubrics'

// Рубрики новостей — один источник.
//
// ⚠️ ЧТО ЗДЕСЯ ЛОВИМ (промт КАРМАНА #905): список рубрик был написан ТРИЖДЫ —
// опции селекта в админке (`collections/Posts.ts`), подписи для ленты и
// страницы материала (`lib/posts.ts`) и значения, которые принимает приёмник
// ВК (`lib/ingest.ts`). Расхождение копий было МОЛЧАЛИВЫМ: новая рубрика,
// добавленная в админке, оставалась без подписи в ленте, а приёмник отвечал
// конвейеру «unknown rubric» и терял догадку классификатора. Тот же класс, что
// с типами объектов карты (разбор #887).

const WEB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

/** Опции селекта рубрики в админке. */
const rubricFieldOptions = (): { label: string; value: string }[] | undefined => {
  const fields = Posts.fields as unknown as {
    name?: string
    options?: { label: string; value: string }[]
  }[]
  return fields.find((field) => field.name === 'rubric')?.options
}

describe('рубрики новостей — один источник', () => {
  it('селект в админке — из общего источника', () => {
    expect(rubricFieldOptions()).toEqual(RUBRIC_OPTIONS)
  })

  it('значения рубрик — те же, что у селекта', () => {
    expect(RUBRIC_VALUES).toEqual(RUBRIC_OPTIONS.map((option) => option.value))
  })

  it('у каждой рубрики — своя непустая подпись', () => {
    for (const rubric of RUBRICS) {
      expect(RUBRIC_LABEL[rubric.value], rubric.value).toBe(rubric.label)
      expect(rubric.label.length, rubric.value).toBeGreaterThan(0)
    }
  })

  // Сторож: список не должен вернуться в потребителей руками. Проверяем не
  // текст списка, а САМ ФАКТ: каждый потребитель берёт рубрики из общего
  // модуля. Иначе правка одной копии снова оставила бы другие старыми.
  //
  // ⚠️ СПИСОК ПОТРЕБИТЕЛЕЙ — ТОЖЕ ПОД ОХРАНОЙ (промт КАРМАНА #1145). Раньше
  // `lib/posts.ts` попадал в список как потребитель, но рубриками он не
  // пользовался — только переэкспортировал подпись из общего модуля, то есть
  // давал второй путь импорта. Теперь подпись берут из `lib/rubrics.ts` прямо
  // потребители (лента и страница материала), и сторож проверяет именно их.
  it('потребители берут рубрики из общего модуля', () => {
    const consumers = [
      'src/collections/Posts.ts',
      'src/lib/ingest.ts',
      'src/app/(frontend)/_components/PostCardList.tsx',
      'src/app/(frontend)/news/[slug]/page.tsx',
    ]
    const offenders = consumers.filter((file) => {
      const text = readFileSync(resolve(WEB_ROOT, file), 'utf8')
      return !/from '[^']*rubrics'/.test(text)
    })
    expect(offenders).toEqual([])
  })
})
