import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { Posts } from '../collections/Posts'

import { codeOf, reexportsRule, ruleOffenders } from './testSupport'
import { RUBRIC_LABEL, RUBRIC_OPTIONS, RUBRIC_VALUES, RUBRICS, rubricLabel } from './rubrics'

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

  // Побайтная сверка: правило показа было написано дважды условием
  // «рубрика есть И известна». Новое правило обязано давать тот же ответ на
  // каждом входе — включая неизвестную рубрику (молчим) и пустую строку.
  it('подпись для показа — то же условие, что было', () => {
    const inputs: (string | null | undefined)[] = [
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
    for (const rubric of inputs) {
      const legacy = Boolean(rubric && RUBRIC_LABEL[rubric])
      expect(Boolean(rubricLabel(rubric)), String(rubric)).toBe(legacy)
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
  //
  // ⚠️ ПУТЬ ИЗМЕНИЛСЯ (промт КАРМАНА #1173). Раньше лента и страница материала
  // брали `RUBRIC_LABEL` из `lib/rubrics.ts` сами и одинаково проверяли «рубрика
  // есть И известна» — правило было написано дважды. Теперь правило одно
  // (`rubricLabel`), а разметку бейджа рисует общий компонент
  // (`_components/RubricBadge.tsx`), и оба потребителя берут именно его.
  it('потребители берут рубрики из общего модуля', () => {
    const consumers = [
      'src/collections/Posts.ts',
      'src/lib/ingest.ts',
      'src/app/(frontend)/_components/RubricBadge.tsx',
    ]
    const offenders = consumers.filter((file) => {
      const code = codeOf(resolve(WEB_ROOT, file))
      return !/from '[^']*rubrics'/.test(code)
    })
    expect(offenders).toEqual([])
  })

  it('лента и страница материала берут общий бейдж рубрики', () => {
    const consumers = [
      'src/app/(frontend)/_components/PostCardList.tsx',
      'src/app/(frontend)/news/[slug]/page.tsx',
    ]
    const offenders = consumers.filter((file) => {
      const code = codeOf(resolve(WEB_ROOT, file))
      return !/from '[^']*RubricBadge'/.test(code)
    })
    expect(offenders).toEqual([])
  })

  // Сторож: подпись рубрики не собирается руками вне общего модуля. Раньше
  // условие «рубрика есть И известна» было написано в двух файлах, и правка
  // одного оставляла второе старое — а это правило ПОКАЗА: неизвестная
  // рубрика перестала бы прятаться в ленте, но осталась бы на странице.
  //
  // ⚠️ ПРАВИЛО ЧТЕНИЯ — ИЗ ОБЩЕГО МЕСТА (промт КАРМАНА #1292): сторож читает
  // КОД, а не комментарии (линза §3, стык 28) — иначе упоминание правила в
  // комментарии выглядело бы как его копия.
  it('подпись рубрики не ищется по карте вне lib/rubrics.ts', () => {
    const offenders = ruleOffenders(resolve(WEB_ROOT, 'src'), (code) => /RUBRIC_LABEL\s*\[/.test(code), {
      allowed: [resolve(WEB_ROOT, 'src/lib/rubrics.ts')],
    })
    expect(offenders).toEqual([])
  })

  // ⚠️ ВТОРОЙ ПУТЬ ИМПОРТА (промт КАРМАНА #1385). Модуль обещает один путь
  // импорта (см. его докстринг: «И ОДИН ПУТЬ ИМПОРТА (промт КАРМАНА #1145)»),
  // а сторожа «не переэкспортировано» у него не было вовсе: переэкспорт рубрик
  // прошёл бы молча, и у правила снова стало два пути — та самая болезнь,
  // что закрывали для рубрик в #1145.
  //
  // Проверка — общая (`lib/testSupport.ts` → `reexportsRule`): она знает ВСЕ
  // формы переэкспорта, включая звёздную (`export * from './rubrics'`), которую
  // прежние копии правила не знали.
  it('правило рубрик не переэкспортируется из другого модуля', () => {
    const owner = {
      names: ['RUBRICS', 'RUBRIC_VALUES', 'RUBRIC_LABEL', 'RUBRIC_OPTIONS', 'rubricLabel'],
      module: 'rubrics',
    }
    const offenders = ruleOffenders(resolve(WEB_ROOT, 'src'), (code) => reexportsRule(code, owner), {
      allowed: [resolve(WEB_ROOT, 'src/lib/rubrics.ts')],
    })
    expect(offenders).toEqual([])
  })
})
