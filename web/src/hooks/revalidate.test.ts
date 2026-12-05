import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { codeOf, relPath, ruleOffenders, sourceFiles, withoutComments } from '../lib/testSupport'

import { REVALIDATE_TARGETS, planPaths, revalidatePlan } from './revalidate'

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
    expect(plan.quiet).toEqual([])
  })

  // ⚠️ АДРЕС МАТЕРИАЛА — ПО ОБЩЕМУ ПРАВИЛУ (промт КАРМАНА #1279, замер 05.12).
  //
  // Материал без слага (записи, созданные ДО правки поля слага — они остались
  // в базе) адресуется по id: `/news/<id>` **открывается** (`findPostBySlug` →
  // `postIdFromAddress`). Но сброс кэша знал только про `/news/<слаг>`, то есть
  // страница такого материала при его правке **не сбрасывалась** — молча, без
  // ошибки и без записи в журнал.
  it('новость без слага сбрасывает свою страницу — по адресу (id)', () => {
    const plan = revalidatePlan(REVALIDATE_TARGETS.posts, { id: 7, slug: '' })
    expect(plan.logged).toEqual(['/', '/news', '/news/7'])
  })

  // ⚠️ И ПРЕЖНИЙ АДРЕС: материал без слага получил слаг — старый адрес
  // (`/news/<id>`) перестал быть его адресом, но по нему материал уже
  // открывался, то есть страницу надо пересобрать.
  it('новость без слага, получившая слаг, сбрасывает и прежний адрес — молча', () => {
    const plan = revalidatePlan(
      REVALIDATE_TARGETS.posts,
      { id: 7, slug: 'novyy' },
      { id: 7, slug: '' },
    )
    expect(plan.logged).toEqual(['/', '/news', '/news/novyy'])
    expect(plan.quiet).toEqual(['/news/7'])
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

  // ⚠️ ПОРЯДОК СБРОСА — ПРЕЖНИЙ (промт КАРМАНА #1334). Два одинаковых цикла
  // сведения кэша сведены в один, но порядок прежний: сначала те пути, что
  // в журнале, потом те, что сбрасываются молча. Журнал — прежний: в нём
  // только `logged`.
  it('пути сбрасываются в прежнем порядке: сначала в журнал, потом молча', () => {
    const plan = revalidatePlan(
      REVALIDATE_TARGETS.posts,
      { id: 7, slug: 'novyy' },
      { id: 7, slug: '' },
    )
    expect(planPaths(plan)).toEqual(['/', '/news', '/news/novyy', '/news/7'])
  })

  it('без прежнего адреса порядок прежний же — журнал, потом молча', () => {
    const plan = revalidatePlan(REVALIDATE_TARGETS.events, { slug: null })
    expect(planPaths(plan)).toEqual(['/', '/program'])
  })
})

// ── Сторож: сброс кэша — в одном месте ──────────────────────────────────────
//
// ⚠️ ЗАЧЕМ. Правило «что сбрасываем при правке коллекции» было написано пятью
// файлами, и правка одного оставляла четыре старых. Сторож не даёт сбросу
// кэша появиться где-то ещё: он — в этом модуле.
//
// ⚠️ БЫЛ СТОРОЖ, КОТОРЫЙ СТОРОЖИЛ НЕ ТОТ ФАКТ (промт КАРМАНА #1292, замер
// 05.12). Сторож искал ВЫЗОВ НАШЕЙ ОБЁРТКИ (`safeRevalidatePath(`) — то есть
// проверял не «сброс кэша живёт в одном месте», а «никто не зовёт нашу
// обёртку». А копия правила, написанная иначе, проходила сторож МОЛЧА:
//
//   • `import { revalidatePath } from 'next/cache'` + `revalidatePath('/news')`
//     — прямой вызов мимо безопасной обёртки;
//   • `revalidateTag('posts')` — сброс по метке.
//
// И это не «теория»: прямой вызов `revalidatePath` НЕ тихий — вне
// Next-рантайма (сборка, скрипт, тест) он бросает, а обёртка
// (`lib/safeRevalidate.ts`) для того и сделана, чтобы это не ломало.
//
// Теперь сторож ловит ФАКТ: сброс кэша идёт через безопасную обёртку, а
// `next/cache` трогает только владелец обёртки.

const SRC_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * Зовёт ли файл сброс кэша напрямую — мимо безопасной обёртки.
 *
 * ⚠️ Правило читает КОД: комментарий с упоминанием `revalidatePath(` — это
 * описание правила, а не его копия (линза §3, стык 28). Поэтому снятие
 * комментариев — часть самого правила, а не забота вызывающего.
 */
const callsCacheResetDirectly = (text: string): boolean => {
  const code = withoutComments(text)
  return (
    /from\s*['"]next\/cache['"]/.test(code) ||
    /(?<![A-Za-z0-9_$])(revalidatePath|revalidateTag)\s*\(/.test(code)
  )
}

describe('сброс кэша — в одном месте', () => {
  it('сброс кэша идёт только через безопасную обёртку', () => {
    // Разрешены ровно два места:
    //   • `hooks/revalidate.ts` — единственный, кто ТРИГГЕРИТ сброс (через
    //     обёртку `safeRevalidatePath`);
    //   • `lib/safeRevalidate.ts` — владелец самой обёртки, то есть единственный,
    //     кто вообще дотрагивается до `next/cache`.
    const offenders = ruleOffenders(SRC_ROOT, callsCacheResetDirectly, {
      allowed: [
        resolve(SRC_ROOT, 'hooks/revalidate.ts'),
        resolve(SRC_ROOT, 'lib/safeRevalidate.ts'),
      ],
    })
    expect(offenders).toEqual([])
  })

  it('модулей с хуками ревалидации — один', () => {
    const hooksRoot = resolve(SRC_ROOT, 'hooks')
    const hookFiles = sourceFiles(hooksRoot)
      .filter((file) => /revalidate/i.test(file))
      // Путь — через общее правило (`relPath`): разделитель каталогов на Windows
      // и на Linux разный, и своя обрезка здесь давала бы зелёный отчёт только
      // на одной системе (на CI — красный).
      .map((file) => relPath(file, hooksRoot))
    expect(hookFiles).toEqual(['revalidate.ts'])
  })
})

// ── Обход сторожа: любое написание копии — нарушение ─────────────────────────
//
// Таблица примеров (линза §3, стык 28): правило проверки само проверяется —
// иначе дыра в нём живёт тихо (как и случилось: прямой вызов `revalidatePath`
// проходил сторож молча десять раундов подряд).

describe('обход сторожа: любое написание сброса кэша — нарушение', () => {
  it.each([
    ["safeRevalidatePath('/news')", false],
    ["mod.revalidatePath('/news')", true],
    ["revalidatePath('/news')", true],
    ["revalidateTag('posts')", true],
    ["import { revalidatePath } from 'next/cache'", true],
    ["import { revalidateTag } from 'next/cache'", true],
    ["const safeRevalidatePath = 1", false],
  ])('написание %s → нарушение: %s', (snippet, expected) => {
    expect(callsCacheResetDirectly(snippet)).toBe(expected)
  })

  it('сторож смотрит код, а не комментарий', () => {
    // Комментарий с упоминанием `revalidatePath(` — это описание правила, а не
    // его копия: сторож читает код (`lib/testSupport.ts` → `ruleOffenders`).
    expect(callsCacheResetDirectly('// revalidatePath("/news")\nconst a = 1')).toBe(false)
    expect(callsCacheResetDirectly('/* revalidatePath("/news") */\nconst a = 1')).toBe(false)
    // А сам модуль ревалидации — чист: он зовёт обёртку, а не `next/cache`.
    expect(callsCacheResetDirectly(codeOf(resolve(SRC_ROOT, 'hooks/revalidate.ts')))).toBe(false)
  })
})
