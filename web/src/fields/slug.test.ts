import { describe, expect, it } from 'vitest'

import { fallbackSlug, formatSlug, slugField } from './slug'

// Слаг: пустым он быть не должен.
//
// ⚠️ ЧТО ЗДЕСЯ ЛОВИМ (промт КАРМАНА #887, замер 02.12): `formatSlug` на
// заголовке без букв и цифр («🎉», «???») даёт ПУСТУЮ строку. Пустой слаг —
// это не адрес, а его отсутствие: материал не открывался по ссылке, а ссылка
// из ленты вела на `/news/` (на ленту). Раньше пустым оставался и РУЧНОЙ
// слаг, обнулившийся нормализацией («!!!», «   »): заголовок в этом случае
// уже не смотрели, и адрес терялся целиком.

type HookArgs = {
  value?: unknown
  data?: Record<string, unknown>
  collection?: { slug: string } | null
}

const slugHook = (): ((args: HookArgs) => unknown) => {
  const field = slugField() as unknown as { hooks?: { beforeValidate?: unknown } }
  const hooks = field.hooks?.beforeValidate
  const fn = Array.isArray(hooks) ? hooks[0] : hooks
  return fn as (args: HookArgs) => unknown
}

describe('нормализация слага', () => {
  it('кириллица, пробелы и ёлочка — как раньше', () => {
    expect(formatSlug('Мы Вятские')).toBe('мы-вятские')
    expect(formatSlug('Ёжик в лесу')).toBe('ёжик-в-лесу')
  })

  it('из заголовка без букв и цифр слаг ПУСТОЙ — корень проблемы', () => {
    expect(formatSlug('🎉')).toBe('')
    expect(formatSlug('???')).toBe('')
    expect(formatSlug('---')).toBe('')
  })
})

describe('запасной адрес', () => {
  it('непустой и безопасный для URL', () => {
    const slug = fallbackSlug('🎉', 'posts')
    expect(slug.length).toBeGreaterThan(0)
    expect(slug).toMatch(/^[a-z0-9-]+$/)
  })

  it('детерминированный', () => {
    expect(fallbackSlug('🎉', 'posts')).toBe(fallbackSlug('🎉', 'posts'))
  })

  it('у разных заголовков — разные адреса', () => {
    expect(fallbackSlug('🎉', 'posts')).not.toBe(fallbackSlug('🎊', 'posts'))
  })
})

describe('слаг', () => {
  it('из заголовка — как раньше', () => {
    expect(slugHook()({ value: undefined, data: { title: 'Мы Вятские' } })).toBe('мы-вятские')
  })

  it('ёлочка и пробелы — как раньше', () => {
    expect(slugHook()({ value: undefined, data: { title: 'Ёжик в лесу' } })).toBe('ёжик-в-лесу')
  })

  it('ручной слаг важнее заголовка — как раньше', () => {
    expect(slugHook()({ value: 'Мой Адрес', data: { title: 'Заголовок' } })).toBe('мой-адрес')
  })

  it('заголовок без букв и цифр — слаг НЕ пустой', () => {
    const slug = slugHook()({ value: undefined, data: { title: '🎉' }, collection: { slug: 'posts' } })
    expect(typeof slug).toBe('string')
    expect(String(slug).length).toBeGreaterThan(0)
    expect(String(slug)).toMatch(/^[a-z0-9-]+$/)
  })

  it('тот же заголовок — тот же адрес', () => {
    const first = slugHook()({ value: undefined, data: { title: '🎉' }, collection: { slug: 'posts' } })
    const second = slugHook()({ value: undefined, data: { title: '🎉' }, collection: { slug: 'posts' } })
    expect(first).toBe(second)
  })

  it('ручной слаг, обнулившийся нормализацией, — берёт заголовок', () => {
    expect(slugHook()({ value: '!!!', data: { title: 'Мы Вятские' } })).toBe('мы-вятские')
  })

  it('ручной слаг из одних пробелов — тоже берёт заголовок', () => {
    expect(slugHook()({ value: '   ', data: { title: 'Мы Вятские' } })).toBe('мы-вятские')
  })
})
