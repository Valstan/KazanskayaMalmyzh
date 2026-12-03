import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { adminOnly } from './adminOnly'
import { adminOrEditor } from './adminOrEditor'
import { adminOrSelf } from './adminOrSelf'
import { hasRole } from './roles'

// Проверка роли — ОДНО правило на все правила доступа (промт КАРМАНА #1111).
//
// ⚠️ ЗАЧЕМ. Проверка «есть ли у пользователя роль» была написана в трёх файлах:
// `adminOnly`, `adminOrEditor`, `adminOrSelf`. Правило доступа — это граница
// («кому и на каких условиях доступен результат»), и граница, написанная в
// нескольких местах, разъезжается при первой же правке.
//
// Здесь проверяем и поведение (роль есть — доступ есть; роли нет — доступа
// нет), и сторож: своя копия проверки роли больше нигде не появляется.

const asUser = (roles: unknown) => ({ req: { user: roles === undefined ? null : { id: 7, roles } } }) as never

describe('роль пользователя — одно правило', () => {
  it('роль есть — роль найдена', () => {
    expect(hasRole({ roles: ['admin'] }, 'admin')).toBe(true)
    expect(hasRole({ roles: ['editor', 'admin'] }, 'admin', 'editor')).toBe(true)
  })

  it('роли нет — роли нет', () => {
    expect(hasRole({ roles: ['editor'] }, 'admin')).toBe(false)
    expect(hasRole({ roles: [] }, 'admin')).toBe(false)
    expect(hasRole({ roles: 'admin' }, 'admin')).toBe(false)
    expect(hasRole(null, 'admin')).toBe(false)
    expect(hasRole(undefined, 'admin')).toBe(false)
    expect(hasRole({}, 'admin')).toBe(false)
  })

  it('правила доступа считают роль одинаково', () => {
    expect(adminOnly(asUser(['admin']))).toBe(true)
    expect(adminOnly(asUser(['editor']))).toBe(false)
    expect(adminOrEditor(asUser(['editor']))).toBe(true)
    expect(adminOrEditor(asUser(['admin']))).toBe(true)
    expect(adminOrEditor(asUser(['viewer']))).toBe(false)
    expect(adminOrSelf(asUser(['admin']))).toBe(true)
    // Обычный пользователь — своя запись: фильтр по id, а не «доступ всем».
    expect(adminOrSelf(asUser(['editor']))).toEqual({ id: { equals: 7 } })
    expect(adminOnly(asUser(undefined))).toBe(false)
  })
})

describe('сторож: своя копия проверки роли не появилась', () => {
  it('в access/ проверка роли — только через roles.ts', () => {
    const accessDir = dirname(fileURLToPath(import.meta.url))
    const offenders = ['adminOnly.ts', 'adminOrEditor.ts', 'adminOrSelf.ts', 'anyone.ts', 'ownRecord.ts', 'payloadServerField.ts']
      .map((name) => resolve(accessDir, name))
      .filter((file) => /roles\.includes\s*\(/.test(readFileSync(file, 'utf8')))
      .map((file) => file.split('\\').pop())
    expect(offenders).toEqual([])
  })
})
