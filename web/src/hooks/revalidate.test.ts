import { readFileSync, readdirSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { REVALIDATE_TARGETS, revalidatePlan } from './revalidate'

// Ревалидация кэша страниц — правило одно на все коллекции.
//
// ⚠️ ЗАЧЕМ (промт КАРМАНА #979). Пять модулей писали одно и то же: «если
// ревалидация не отключена — сбросить кэш вот этих страниц». Форма совпадала,
// отличались только список путей и подпись в журнале. Теперь форма одна, а
// отличаются только данные — и их можно проверить тестом.
//
// Проверяем ПЛАН (список путей), а не вызов `revalidatePath`: он живёт в
// `lib/safeRevalidate.ts` и вне Next-рантайма ничего не делает (тихо, по
// замыслу). План — чистая функция: его и проверяем.

describe('план ревалидации', () => {
  it('афиша сбрасывает главную и программу', () => {
    const plan = revalidatePlan(REVALIDATE_TARGETS.events, { slug: null })
    expect(plan.logged).toEqual(['/', '/program'])
    expect(plan.quiet).toEqual([])
  })

  it('галерея сбрасывает свою страницу', () => {
    expect(revalidatePlan(REVALIDATE_TARGETS.gallery).logged).toEqual(['/gallery'])
  })

  it('страницы (документы) сбрасывают статический маршрут', () => {
    expect(revalidatePlan(REVALIDATE_TARGETS.pages).logged).toEqual(['/[slug]'])
  })

  it('карта сбрасывает свою страницу', () => {
    expect(revalidatePlan(REVALIDATE_TARGETS.festivalMap).logged).toEqual(['/map'])
  })

  it('новость сбрасывает главную, ленту и свою страницу', () => {
    const plan = revalidatePlan(REVALIDATE_TARGETS.posts, { slug: 'zagolovok' })
    expect(plan.logged).toEqual(['/', '/news', '/news/zagolovok'])
    expect(plan.quiet).toEqual([])
  })

  it('новость без слага сбрасывает главную и ленту', () => {
    const plan = revalidatePlan(REVALIDATE_TARGETS.posts, { slug: null })
    expect(plan.logged).toEqual(['/', '/news'])
  })

  // ⚠️ Прежний адрес материала сбрасывается, но в журнал не попадает: это
  // протухшая страница, а не «место», которое надо назвать.
  it('смена слага сбрасывает и прежний адрес — молча', () => {
    const plan = revalidatePlan(
      REVALIDATE_TARGETS.posts,
      { slug: 'novyy' },
      { slug: 'staryy' },
    )
    expect(plan.logged).toEqual(['/', '/news', '/news/novyy'])
    expect(plan.quiet).toEqual(['/news/staryy'])
  })

  it('слаг не менялся — прежний адрес не сбрасывается повторно', () => {
    const plan = revalidatePlan(
      REVALIDATE_TARGETS.posts,
      { slug: 'odin' },
      { slug: 'odin' },
    )
    expect(plan.quiet).toEqual([])
  })
})

// ── Сторож: сброс кэша — в одном месте ──────────────────────────────────────
//
// ⚠️ ЗАЧЕМ. Правило «что сбрасываем при правке коллекции» было написано пятью
// файлами, и правка одного оставляла четыре старых. Сторож не даёт сбросу
// кэша появиться где-то ещё: он — в этом модуле.

describe('сброс кэша — в одном месте', () => {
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

  it('safeRevalidatePath вызывается только из модуля ревалидации', () => {
    const allowed = resolve(SRC_ROOT, 'hooks/revalidate.ts')
    const offenders = sourceFiles(SRC_ROOT)
      .filter((file) => file !== allowed)
      .filter((file) => /safeRevalidatePath\s*\(/.test(readFileSync(file, 'utf8')))
      .map((file) => relative(SRC_ROOT, file).split('\\').join('/'))
    expect(offenders).toEqual([])
  })

  it('модулей с хуками ревалидации — один', () => {
    const hookFiles = sourceFiles(resolve(SRC_ROOT, 'hooks'))
      .filter((file) => /revalidate/i.test(file))
      .map((file) => relative(SRC_ROOT, file).split('\\').join('/'))
    expect(hookFiles).toEqual(['hooks/revalidate.ts'])
  })
})
