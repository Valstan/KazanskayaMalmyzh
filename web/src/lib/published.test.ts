import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it, vi } from 'vitest'

import { readPublished, type PublishedReader } from './published'
import { PUBLISHED_WHERE, publishedWhere } from './publishedWhere'
import { codeOf, relPath, ruleOffenders, withoutComments } from './testSupport'

// Читатель published-документов — общий путь для /program, /map, /gallery.
// Проверяем то, что раньше было копией в трёх страницах и что молча ломало
// страницу при упавшей базе.

const readerWith = (docs: unknown[]): PublishedReader => ({
  find: async () => ({ docs }),
})

describe('чтение опубликованного', () => {
  it('отбирает только published и уважает сортировку и предел', async () => {
    const calls: unknown[] = []
    const reader: PublishedReader = {
      find: async (args) => {
        calls.push(args)
        return { docs: [{ id: 1 }] }
      },
    }

    const docs = await readPublished(reader, { collection: 'events', sort: 'startDate', limit: 100 })

    expect(docs).toEqual([{ id: 1 }])
    expect(calls[0]).toEqual({
      collection: 'events',
      where: { _status: { equals: 'published' } },
      sort: 'startDate',
      limit: 100,
    })
  })

  it('без сортировки и предела запрос не раздувается лишним', async () => {
    const calls: unknown[] = []
    const reader: PublishedReader = {
      find: async (args) => {
        calls.push(args)
        return { docs: [] }
      },
    }

    await readPublished(reader, { collection: 'gallery' })

    expect(calls[0]).toEqual({ collection: 'gallery', where: { _status: { equals: 'published' } } })
  })

  it('отказ не роняет страницу, но виден в журнале', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const reader: PublishedReader = {
      find: async () => {
        throw new Error('база недоступна')
      },
    }

    const docs = await readPublished(reader, { collection: 'events' })

    expect(docs).toEqual([])
    expect(warn).toHaveBeenCalledOnce()
    expect(String(warn.mock.calls[0]?.[0])).toContain('events')
    expect(String(warn.mock.calls[0]?.[1])).toContain('база недоступна')
    warn.mockRestore()
  })

  it('пустая база — пустой список, а не отказ', async () => {
    const reader = readerWith([])
    expect(await readPublished(reader, { collection: 'posts' })).toEqual([])
  })

  // ⚠️ Свой отбор ДОБАВЛЯЕТСЯ к правилу published, а не замещает его (разбор
  // #507). Раньше было `where: where ?? PUBLISHED_WHERE`: комментарий обещал
  // «published И ещё что-то», а код отбрасывал правило published целиком — и
  // вызывающий вынужден был дописывать `_status` руками (в `lib/posts.ts` так и
  // было: правило published написано ВТОРЫМ текстом).
  it('свой отбор не отбрасывает правило published', async () => {
    const calls: unknown[] = []
    const reader: PublishedReader = {
      find: async (args) => {
        calls.push(args)
        return { docs: [] }
      },
    }

    await readPublished(reader, { collection: 'posts', where: { slug: { equals: 'zagolovok' } } })

    expect(calls[0]).toEqual({
      collection: 'posts',
      where: {
        and: [{ _status: { equals: 'published' } }, { slug: { equals: 'zagolovok' } }],
      },
    })
  })

  it('правило published — одно на всех: свой отбор добавляется к нему', () => {
    expect(publishedWhere()).toEqual(PUBLISHED_WHERE)
    expect(publishedWhere({ slug: { equals: 'a' } })).toEqual({
      and: [PUBLISHED_WHERE, { slug: { equals: 'a' } }],
    })
  })

  // Правило отдаётся СВЕЖИМ объектом: Payload правит `where` на месте
  // (`sanitizeWhereQuery` переименовывает и удаляет ключи), и общий константный
  // объект, отданный наружу, — это риск того, что правка одного запроса
  // испортит правило для следующих.
  it('каждый вызов отдаёт свежий объект — общий не портится', () => {
    const first = publishedWhere()
    const second = publishedWhere()
    expect(first).not.toBe(second)
    expect(first).toEqual(second)

    // Правка «наружу» (как это делает Payload) не задевает следующий вызов.
    ;(first as { _status?: unknown })._status = { equals: 'draft' }
    expect(publishedWhere()).toEqual(PUBLISHED_WHERE)
  })
})

// ── Сторож: афиша читается одним хелпером ───────────────────────────────────
//
// ⚠️ ЧТО БЫЛО: /map и /program читали опубликованную афишу ОДИНАКОВЫМ запросом,
// но запрос был написан в каждой странице своей строкой: `collection: 'events'`,
// `sort: 'startDate'`, `limit: 100`. Правка одной страницы (другой предел,
// другая сортировка) оставляла вторую старой — и карта показывала не всю
// афишу, а программа — всю.
//
// Теперь чтение афиши — одна функция (`findPublishedEvents` в `lib/published.ts`),
// а сторож ниже не даёт страницам вернуться к своему запросу.

const SRC_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** Строка читает афишу из базы. Объединение типов — не чтение. */
const isEventsQuery = (line: string): boolean => {
  if (line.includes('|')) return false
  return (
    // `collection: 'events'` и `collection: "events"` — одно и то же написание
    // правила (кавычки в проекте не закреплены).
    /collection\s*:\s*['"]events['"]/.test(line) ||
    // `collection: EVENTS` — имя константы.
    /collection\s*:\s*EVENTS\b/.test(line) ||
    // `findPublished<'events'>` / `findPublished<"events">`.
    /findPublished<[^>]*['"]events['"]/.test(line)
  )
}

describe('афиша читается одним хелпером', () => {
  it('коллекцию events читает только lib/published.ts', () => {
    const offenders = ruleOffenders(
      SRC_ROOT,
      (code) => code.split(/\r?\n/).some(isEventsQuery),
      { allowed: [resolve(SRC_ROOT, 'lib/published.ts')] },
    )
    expect(offenders).toEqual([])
  })
})

// ── Обход сторожа: любое написание копии — нарушение ─────────────────────────
//
// ⚠️ БЫЛА ОДНА СИНТАКСИЧЕСКАЯ ФОРМА (промт КАРМАНА #1188). Сторож искал
// `collection: 'events'` — только одинарные кавычки. Копия правила, написанная
// иначе, проходила сторож молча:
//
//   • `collection: "events"`      — двойные кавычки;
//   • `collection: EVENTS`        — имя константы.
//
// То есть сторож проверял не свойство («здесь читают коллекцию events»), а
// одно написание строки. Проверка теперь — по факту: любое написание запроса
// коллекции `events` вне `lib/published.ts` — нарушение.
//
// ⚠️ И ЧТО БЫЛО ЕЩЁ ОДНО (промт КАРМАНА #1292). Сторож читал исходник ВМЕСТЕ с
// комментариями, то есть правило «сторож смотрит код, а не комментарий» (линза
// §3, стык 28) было написано в проекте — но не выполнялось. Теперь читается
// код (`lib/testSupport.ts` → `ruleOffenders`).

describe('обход сторожа: любое написание запроса афиши — нарушение', () => {
  it.each([
    ["collection: 'events'", true],
    ['collection: "events"', true],
    ['collection: EVENTS', true],
    ["findPublished<'events'>", true],
    ['findPublished<"events">', true],
    ["collection: 'posts'", false],
    ["collection: 'visitor-facts'", false],
    ["collection: 'events-archive'", false],
  ])('написание %s → нарушение: %s', (line, expected) => {
    expect(isEventsQuery(line)).toBe(expected)
  })
})

// ── Правило published — один текст на весь проект (разбор #832) ───────────────
//
// ⚠️ ГДЕ БЫЛО ТРИ КОПИИ. Условие «опубликован = `_status = published`» было
// написано трижды: в `lib/published.ts`, в правиле доступа
// (`access/authenticatedOrPublished.ts`) и в `app/sitemap.ts`. Это ровно та
// расхождённость, которую проект уже сводил дважды (#480, #507) — и здесь она
// тем опаснее, что sitemap и страницы должны считать «опубликованное»
// ОДИНАКОВО: разойдутся — lastmod в карте сайта будет указывать на материалы,
// которых на странице нет.
//
// Теперь текст правила один (`lib/publishedWhere.ts`), а сторож не даёт ему
// размножиться снова.
//
// ⚠️ БЫЛА ОДНА СИНТАКСИЧЕСКАЯ ФОРМА (промт КАРМАНА #1292, замер 05.12).
// Сторож искал `_status: { equals: 'published' }` — только одинарные кавычки.
// Копия правила, написанная иначе, проходила сторож МОЛЧА:
//
//   • `_status: { equals: "published" }` — двойные кавычки;
//   • `_status: { equals: 'published' }` с другими пробелами.
//
// То есть сторож проверял не свойство («здесь выписано условие published»), а
// одно написание строки — и отчёт был зелёный при красном факте. Ровно та же
// болезнь, что чинили для запроса афиши выше (#1188) и для правила роли: копия
// одного правила, написанная иначе, проходит сторож молча.
//
// Теперь проверка — ПО ФАКТУ: условие published, написанное руками, — это
// поле `_status` со значением `published`; кавычки и пробелы не важны.

/** Написано ли условие published руками — ЛЮБЫМ написанием. */
const writesPublishedRule = (text: string): boolean =>
  /_status\s*:\s*\{\s*equals\s*:\s*['"`]published['"`]\s*\}/.test(withoutComments(text))

describe('правило published написано в одном месте', () => {
  it('нигде, кроме общего модуля, условие не выписано руками', () => {
    const offenders = ruleOffenders(SRC_ROOT, writesPublishedRule, {
      allowed: [resolve(SRC_ROOT, 'lib/publishedWhere.ts')],
    })
    expect(offenders).toEqual([])
  })
})

// ── Обход сторожа: любое написание условия published — нарушение ─────────────
//
// Таблица примеров (линза §3, стык 28): правило проверки само проверяется —
// иначе дыра в нём живёт тихо (как и случилось: двойные кавычки проходили
// сторож молча десять раундов подряд).

describe('обход сторожа: любое написание условия published — нарушение', () => {
  it.each([
    ["where: { _status: { equals: 'published' } }", true],
    ['where: { _status: { equals: "published" } }', true],
    ['where: { _status:{equals:"published"} }', true],
    ['where: { _status: { equals: `published` } }', true],
    ["where: { _status: { equals: 'draft' } }", false],
    ["where: { slug: { equals: 'published' } }", false],
    ['// _status: { equals: "published" }', false],
  ])('написание %s → нарушение: %s', (snippet, expected) => {
    expect(writesPublishedRule(snippet)).toBe(expected)
  })

  it('сторож смотрит код, а не комментарий', () => {
    const file = resolve(SRC_ROOT, 'lib/publishedWhere.ts')
    expect(codeOf(file)).not.toContain('⚠️')
    expect(relPath(file, SRC_ROOT)).toBe('lib/publishedWhere.ts')
    expect(readFileSync(file, 'utf8')).toContain('⚠️')
  })
})
