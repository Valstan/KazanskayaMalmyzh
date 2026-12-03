import { readFileSync, readdirSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { errorAsIs, errorOrText, errorReason } from './errors'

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

const sourceFiles = (dir: string): string[] => {
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = resolve(dir, entry.name)
    if (entry.isDirectory()) out.push(...sourceFiles(full))
    else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) out.push(full)
  }
  return out
}

describe('сторож: причина отказа — один модуль', () => {
  it('вне lib/errors.ts правило не пишут своей строкой', () => {
    const allowed = resolve(SRC_ROOT, 'lib/errors.ts')
    const offenders = sourceFiles(SRC_ROOT)
      .filter((file) => file !== allowed)
      .filter((file) =>
        readFileSync(file, 'utf8')
          .split(/\r?\n/)
          .some((line) => /instanceof\s+Error\s*\?/.test(line)),
      )
      .map((file) => relative(SRC_ROOT, file))
    expect(offenders).toEqual([])
  })
})
