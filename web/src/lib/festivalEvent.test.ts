import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { codeOf, importsModule, reexportsRule, relPath, ruleOffenders, sourceFiles, withoutComments } from './testSupport'

// Форма события афиши — ОДИН владелец.
//
// ⚠️ БЫЛО (промт КАРМАНА #1411). Форма события была объявлена в ТРЁХ модулях:
// `lib/venues.ts` → `VenueEvent`, `lib/seo.ts` → `FestivalSubEvent`,
// `_components/ProgramLive.tsx` → `ProgramEvent`. Копии разошлись по мелочам
// (у `VenueEvent` не было `summary`, у `ProgramEvent` был `id`), и разъезд этот
// МОЛЧАЛИВЫЙ: типы проверяет компилятор, а не рантайм.
//
// Теперь владелец один — `lib/festivalEvent.ts`, и ниже два сторожа:
//   • форма объявлена в одном модуле (правка формы не разъезжается);
//   • второго пути импорта нет (тип не переэкспортируется из потребителя —
//     правило раунда #1385).

const SRC_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const EVENT_OWNER = resolve(SRC_ROOT, 'lib/festivalEvent.ts')

/**
 * Объявлен ли в коде тип-литерал с полями события.
 *
 * ⚠️ Комментарии снимаются САМИМ правилом (линза §3, стык 28): упоминание
 * формы в комментарии — это описание правила, а не его копия.
 */
const declaresEventShape = (text: string): boolean => {
  const code = withoutComments(text)
  const blocks =
    code.match(/(?:type\s+[A-Za-z_$][\w$]*\s*=\s*\{|interface\s+[A-Za-z_$][\w$]*\s*\{)[^}]*\}/gs) ?? []
  return blocks.some(
    (block) =>
      /\bstartDate\??\s*:\s*string\b/.test(block) && /\bendDate\??\s*:\s*string\b/.test(block),
  )
}

describe('форма события объявлена в одном модуле', () => {
  it('копии формы нет нигде, кроме владельца', () => {
    const offenders = ruleOffenders(SRC_ROOT, declaresEventShape, {
      allowed: [EVENT_OWNER],
      // `payload-types.ts` — файл, СГЕНЕРИРОВАННЫЙ Payload'ом из коллекции
      // (`pnpm generate:types`): форма события там не «написана руками», а
      // выведена из объявления коллекции `events`. Править его нельзя, и
      // назвать его копией — неправда.
      skip: (file) => relPath(file, SRC_ROOT) === 'payload-types.ts',
    })
    expect(offenders).toEqual([])
  })

  it('владелец объявляет форму', () => {
    expect(declaresEventShape(codeOf(EVENT_OWNER))).toBe(true)
  })
})

describe('у формы события один путь импорта', () => {
  it('потребители берут форму у владельца, а не у себя', () => {
    const consumers = sourceFiles(SRC_ROOT)
      .filter((file) => file !== EVENT_OWNER)
      .filter((file) => importsModule(codeOf(file), 'festivalEvent'))
      .map((file) => relPath(file, SRC_ROOT))
    expect(consumers.sort()).toEqual([
      'app/(frontend)/_components/ProgramLive.tsx',
      'app/(frontend)/program/page.tsx',
      'lib/seo.ts',
      'lib/venues.ts',
    ])
  })

  it('форма не переэкспортируется из другого модуля', () => {
    const offenders = ruleOffenders(
      SRC_ROOT,
      (code) =>
        reexportsRule(code, {
          names: ['FestivalEvent', 'FestivalEventItem', 'FestivalVenue'],
          module: 'festivalEvent',
        }),
      { allowed: [EVENT_OWNER] },
    )
    expect(offenders).toEqual([])
  })
})

// ── Обход сторожа: нарушение ловится в любом написании ───────────────────────
//
// Таблица примеров (линза §3, стык 28): правило проверки само проверяется —
// иначе дыра в нём живёт тихо.

describe('обход сторожа: копия формы ловится в любом написании', () => {
  it.each([
    ['type VenueEvent = { title: string; startDate: string; endDate?: string | null }', true],
    ["type VenueEvent = { startDate: string; endDate?: string | null }", true],
    ['interface VenueEvent { startDate: string; endDate?: string | null }', true],
    ['type EventInterval = { start: number; end: number | null; time: string }', false],
    ['export const eventInterval = (startDate: string | null, endDate: string | null) => 1', false],
    ['// type VenueEvent = { startDate: string; endDate?: string | null }', false],
  ])('написание %s → копия формы: %s', (snippet, expected) => {
    expect(declaresEventShape(snippet)).toBe(expected)
  })
})
