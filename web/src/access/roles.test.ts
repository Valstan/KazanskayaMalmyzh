import { readFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { sourceFiles, withoutComments } from '../lib/testSupport'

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
  // ⚠️ ПОЧЕМУ ОБХОД ВСЕГО ПРОЕКТА, А НЕ КАТАЛОГА access/ (промт КАРМАНА #1173,
  // замер 04.12). Сторож был написан на ШЕСТЬ файлов каталога `access/` — то
  // есть он проверял ровно то место, где копий и не было. А копии жили в
  // другом файле: `collections/Users.ts` — правило «кто может в админку» и
  // правило «кто может менять роли» были написаны там руками.
  //
  // Итог прежней проверки — ЛОЖНЫЙ ЗЕЛЁНЫЙ: правило «проверка роли — одно
  // правило (`roles.ts` → `hasRole`)» в проекте нарушалось дважды, а сторож
  // рапортовал «нарушений нет». Это ровно тот класс «ошибка, которую глотают
  // молча»: зелёный отчёт при красном факте.
  //
  // Теперь обход — весь `src/` (`lib/testSupport.ts` → `sourceFiles`), и
  // разрешён ровно один файл: сам `access/roles.ts` — правило.
  it('во всём проекте проверка роли — только через roles.ts', () => {
    const SRC_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
    const allowed = resolve(SRC_ROOT, 'access/roles.ts')
    const offenders = sourceFiles(SRC_ROOT)
      .filter((file) => file !== allowed)
      .filter((file) => readsRoles(readFileSync(file, 'utf8')))
      .map((file) => relative(SRC_ROOT, file).split('\\').join('/'))
    expect(offenders).toEqual([])
  })
})

// ── Что считается «своей копией проверки роли» ─────────────────────────────
//
// ⚠️ БЫЛА ОДНА СИНТАКСИЧЕСКАЯ ФОРМА (промт КАРМАНА #1188). Сторож искал
// `roles.includes(` — то есть ровно одно написание. Копия правила, написанная
// иначе, проходила сторож молча:
//
//   • `user.roles?.includes('admin')`   — точка не сразу после «roles»;
//   • `(user.roles ?? []).includes('admin')`;
//   • `roles.includes('admin')`         — без префикса;
//   • `['admin'].includes(user.roles[0])`.
//
// То есть сторож проверял не то свойство: он ловил написание, а не факт
// «здесь решают, есть ли у пользователя роль». Проверка теперь — по факту:
// читается массив ролей И проверяется членство.
//
// Граница названа честно: ловится проверка «роль есть / роли нет».
// Другие классы ошибок (`instanceof ValidationError`) — не этот отказ и под
// правило не подпадают.

/** Читает ли файл массив ролей и проверяет ли членство. */
const readsRoles = (text: string): boolean => {
  const code = withoutComments(text)
  return /\.roles\b/.test(code) || /\broles\b[^\n;]*\.includes\s*\(/.test(code)
}

describe('обход сторожа: любое написание копии — нарушение', () => {
  it.each([
    ['user.roles.includes(\'admin\')', true],
    ['user.roles?.includes(\'admin\')', true],
    ['(user.roles ?? []).includes(\'admin\')', true],
    ['roles.includes(\'admin\')', true],
    ['[\'admin\'].includes(user.roles[0])', true],
    ['const roles = user.roles; roles.includes(\'admin\')', true],
    ['user.name', false],
    ['name: \'roles\'', false],
    ['defaultValue: [\'editor\']', false],
    ['roles: (\'admin\' | \'editor\')[]', false],
  ])('написание %s → нарушение: %s', (snippet, expected) => {
    expect(readsRoles(snippet)).toBe(expected)
  })
})

// ⚠️ ПОБАЙТОВАЯ СВЕРКА ПОВЕДЕНИЯ (промт КАРМАНА #1173).
//
// Замена двух рукописных проверок роли в `collections/Users.ts` на общее
// правило `hasRole` обязана дать ТОТ ЖЕ ответ на КАЖДОМ входе — иначе это
// не «безопасное обслуживание», а смена прав. Ниже — обе прежние формулы
// (как они были написаны руками) и новое правило; сравнение идёт по всему
// набору входов, а не по паре примеров.
//
// Формулы «как было» — сняты дословно из `collections/Users.ts` до правки.
const legacyAdminAccess = (user: { roles?: unknown } | null): boolean =>
  Boolean(
    user &&
      Array.isArray(user.roles) &&
      (user.roles.includes('admin') || user.roles.includes('editor')),
  )

const legacyRolesUpdate = (user: { roles?: unknown } | null): boolean =>
  Boolean(user && Array.isArray(user.roles) && user.roles.includes('admin'))

describe('замена копий проверки роли не меняет ответ', () => {
  const users: ({ roles?: unknown } | null)[] = [
    null,
    undefined as unknown as { roles?: unknown },
    {},
    { roles: [] },
    { roles: 'admin' },
    { roles: 'editor' },
    { roles: ['admin'] },
    { roles: ['editor'] },
    { roles: ['viewer'] },
    { roles: ['admin', 'editor'] },
    { roles: ['editor', 'admin'] },
    { roles: ['viewer', 'admin'] },
    { roles: ['viewer', 'editor'] },
    { roles: [null] },
    { roles: ['ADMIN'] },
  ]

  it('«кто может в админку»: прежняя формула и adminOrEditor совпадают', () => {
    for (const user of users) {
      expect(adminOrEditor(asUser(user?.roles))).toBe(legacyAdminAccess(user ?? null))
    }
  })

  it('«кто может менять роли»: прежняя формула и hasRole совпадают', () => {
    for (const user of users) {
      expect(hasRole(user ?? null, 'admin')).toBe(legacyRolesUpdate(user ?? null))
    }
  })
})
