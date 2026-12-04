import { readFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { errorAsIs, errorOrText, errorReason } from './errors'
import { sourceFiles, withoutComments } from './testSupport'

// Причина отказа — ОДНО правило на проект (промт КАРМАНА #1111).
//
// ⚠️ ЧТО БЫЛО. Правило «как причина отказа выглядит в журнале» было написано
// восемью текстами в семи файлах: в двух — отдельной функцией `reason` (своя
// копия в `lib/published.ts` и в `app/sitemap.ts`), в шести — прямо в строке
// журнала. Правило, написанное много раз, разъезжается при первой же правке:
// одна копия учит показывать `error.message`, другая — `String(error)`, — и
// рядом с одной и той же ошибкой видны два разных текста. Журнал читает
// оператор, и по нему он решает, чинить ли.
//
// Теперь причина — одна функция, а сторож ниже не даёт копии вернуться.

describe('причина отказа', () => {
  it('ошибка — её сообщение', () => {
    expect(errorReason(new Error('boom'))).toBe('boom')
    expect(errorReason(new TypeError('не то'))).toBe('не то')
  })

  it('не-ошибка — её текст', () => {
    expect(errorReason('boom')).toBe('boom')
    expect(errorReason(42)).toBe('42')
    expect(errorReason(null)).toBe('null')
    expect(errorReason(undefined)).toBe('undefined')
  })

  it('значение как пришло — для журнала', () => {
    expect(errorAsIs(new Error('boom'))).toBe('boom')
    const value = { code: 42 }
    expect(errorAsIs(value)).toBe(value)
  })

  it('запасной текст — если отказ не ошибка', () => {
    expect(errorOrText(new Error('boom'), 'fetch failed')).toBe('boom')
    expect(errorOrText('не ошибка', 'fetch failed')).toBe('fetch failed')
    expect(errorOrText(undefined, 'fetch failed')).toBe('fetch failed')
  })
})

// ── Сторож: своя копия правила не появилась ─────────────────────────────────

const SRC_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

describe('сторож: причина отказа — один модуль', () => {
  it('вне lib/errors.ts правило не пишут своей строкой', () => {
    const allowed = resolve(SRC_ROOT, 'lib/errors.ts')
    const offenders = sourceFiles(SRC_ROOT)
      .filter((file) => file !== allowed)
      .filter((file) => checksErrorClass(readFileSync(file, 'utf8')))
      .map((file) => relative(SRC_ROOT, file))
    expect(offenders).toEqual([])
  })
})

// ── Что считается «своей копией правила» ───────────────────────────────────
//
// ⚠️ БЫЛА ОДНА СИНТАКСИЧЕСКАЯ ФОРМА (промт КАРМАНА #1188). Сторож искал
// `instanceof Error ?` — то есть ровно тернарную запись. Копия правила,
// написанная иначе, проходила сторож молча:
//
//   • `if (e instanceof Error) return e.message`;
//   • `error instanceof Error && error.message`;
//   • `const message = error instanceof Error ? error.message : String(error)`
//     в форме, где тернарника стоит после других выражений.
//
// То есть сторож проверял не свойство («здесь решают, ошибка это или нет»), а
// одно написание тернарника. Проверка теперь — по факту: где в проекте
// спрашивают «это вообще ошибка?», там должен быть один модуль.
//
// Граница названа честно: ловится проверка `instanceof Error`. Другие классы
// (`instanceof ValidationError`) — это НЕ «как выглядит причина отказа», а
// отдельная проверка класса, и под правило они не подпадают.

/** Спрашивает ли файл «это ошибка?» — ЛЮБОЕ написание. */
const checksErrorClass = (text: string): boolean =>
  /instanceof\s+Error\b/.test(withoutComments(text))

describe('обход сторожа: любое написание копии — нарушение', () => {
  it.each([
    ['error instanceof Error ? error.message : String(error)', true],
    ['if (e instanceof Error) return e.message', true],
    ['error instanceof Error && error.message', true],
    ['const reason = error instanceof Error ? error.message : error', true],
    ['if (!(error instanceof Error)) throw error', true],
    ['err instanceof ValidationError', false],
    ['err instanceof TypeError', false],
    ['error.message', false],
  ])('написание %s → нарушение: %s', (snippet, expected) => {
    expect(checksErrorClass(snippet)).toBe(expected)
  })
})
