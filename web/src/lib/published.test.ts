import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it, vi } from 'vitest'

import { readPublished, type PublishedReader } from './published'
import { isPublishedStatus, PUBLISHED_STATUS, PUBLISHED_WHERE, publishedWhere } from './publishedWhere'
import { codeOf, relPath, reexportsRule, ruleOffenders, writesValue, withoutComments } from './testSupport'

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

  // ⚠️ ПРЕДЕЛ НОЛЬ — ЭТО ПРЕДЕЛ, А НЕ «ПРЕДЕЛА НЕТ» (промт КАРМАНА #0, замер
  // 10.12).
  //
  // Проверка предела была на ИСТИННОСТЬ (`limit ? { limit } : {}`), а ноль —
  // ложное значение, то есть ключ `limit` отбрасывался и Payload подставлял
  // свой предел по умолчанию (10). То есть страница, попросившая «ноль
  // записей», получала десять.
  //
  // Замерено на живом коде до правки: `readPublished(reader, { limit: 0 })`
  // уходил в базу БЕЗ ключа `limit`:
  //
  //   limit: 0   -> {"collection":"events","where":{"_status":{"equals":"published"}}}
  //   limit: 5   -> {"collection":"events","where":{…},"limit":5,"depth":0}
  //
  // Красный прогон этого теста ДО правки: `expected { …, limit: 0 } to deeply
  // equal { … }` — ключа `limit` не было.
  it('предел 0 доходит до запроса, а не отбрасывается как «нет предела»', async () => {
    const calls: unknown[] = []
    const reader: PublishedReader = {
      find: async (args) => {
        calls.push(args)
        return { docs: [] }
      },
    }

    await readPublished(reader, { collection: 'events', limit: 0 })

    expect(calls[0]).toEqual({
      collection: 'events',
      where: { _status: { equals: 'published' } },
      limit: 0,
    })
  })

  // ⚠️ СОСЕДНИЙ ПРЕДЕЛ ПРОВЕРЯЕТСЯ ТОЧНО ТАК ЖЕ (промт КАРМАНА #0). `depth` —
  // тоже предел, и он проверяется на «задан ли», а не на истинность: `depth:
  // 0` проходит и в запрос доходит. Раньше два предела в одном литерале
  // проверялись по-разному, и одно из них на ноле вело себя не так, как
  // обещает.
  it('предел глубины 0 — тоже заданный предел', async () => {
    const calls: unknown[] = []
    const reader: PublishedReader = {
      find: async (args) => {
        calls.push(args)
        return { docs: [] }
      },
    }

    await readPublished(reader, { collection: 'gallery', depth: 0 })

    expect(calls[0]).toEqual({
      collection: 'gallery',
      where: { _status: { equals: 'published' } },
      depth: 0,
    })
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

// ── Владелец правила published (промт КАРМАНА #1307) ─────────────────────────
//
// Правило published теперь живёт в одном месте целиком: значение
// (`PUBLISHED_STATUS`), проверка (`isPublishedStatus`) и отбор
// (`publishedWhere`). Здесь — побайтная сверка «старое vs ново»: вывод прежний.
//
// ⚠️ ПОЧЕМУ СВЕРКА ИМЕННО ТАКАЯ. Владелец изменился (значение стало
// константой, а не литералом в двух местах), и если бы вывод хоть где-то
// отличался — это была бы смена поведения, а не «безопасное обслуживание».
// Поэтому проверяем ВЫВОД, а не исходник: отбор — тем же объектом, что и
// раньше, проверка — тем же смыслом.

describe('владелец правила published', () => {
  it('значение статуса — прежнее, побайтно', () => {
    expect(PUBLISHED_STATUS).toBe('published')
  })

  it('отбор опубликованного — прежний, побайтно', () => {
    expect(publishedWhere()).toEqual({ _status: { equals: 'published' } })
    expect(PUBLISHED_WHERE).toEqual({ _status: { equals: 'published' } })
  })

  it('проверка статуса — прежняя по смыслу', () => {
    expect(isPublishedStatus('published')).toBe(true)
    expect(isPublishedStatus('draft')).toBe(false)
    expect(isPublishedStatus(undefined)).toBe(false)
    expect(isPublishedStatus(null)).toBe(false)
    expect(isPublishedStatus('Published')).toBe(false)
    expect(isPublishedStatus('publishedly')).toBe(false)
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

// ── Правило published — один источник на весь проект (разбор #832, #1307) ─────
//
// ⚠️ ГДЕ БЫЛО ТРИ КОПИИ. Условие «опубликован = `_status = published`» было
// написано трижды: в `lib/published.ts`, в правиле доступа
// (`access/authenticatedOrPublished.ts`) и в `app/sitemap.ts`. Это ровно та
// расхождённость, которую проект уже сводил дважды (#480, #507) — и здесь она
// тем опаснее, что sitemap и страницы должны считать «опубликованное»
// ОДИНАКОВО: разойдутся — lastmod в карте сайта будет указывать на материалы,
// которых на странице нет.
//
// ⚠️ И ЧЕТВЁРТОЕ МЕСТО — ПРИЁМНИК (промт КАРМАНА #1307, замер 05.12).
// Три потребителя выше берут ОТБОР (`publishedWhere()`), а приёмник
// (`lib/ingest.ts`) — ещё и ЗНАЧЕНИЕ: он пишет `_status` в тело поста и
// проверяет «опубликован ли пост» (по этой проверке решает — трогать
// опубликованное или нет). Обе операции были написаны руками:
//
//   • `lib/ingest.ts` → `post._status === 'published'`;
//   • `lib/ingest.ts` → `{ _status: 'published' }`.
//
// ⚠️ ПОЧЕМУ СТОРОЖ БЫЛ ЗЕЛЁНЫЙ ПРИ КРАСНОМ ФАКТЕ. Сторож искал ОДНУ форму
// правила — `_status: { equals: 'published' }`. То есть он проверял не
// свойство («здесь правило published написано руками»), а ОДНО написание —
// ровно та болезнь, что закрывали для запроса афиши (#1188), для правила роли
// и в раунде #1292 («сторож ловит факт, а не написание»). Две другие формы
// проходили молча, а правило в проекте было в трёх местах.
//
// ⚠️ КАК ТЕПЕРЬ. Проверка — ПО ФАКТУ: «значение статуса написано руками»
// ловится общим правилом проекта (`lib/testSupport.ts` → `writesValue`),
// которое сравнивает САМО значение, а не любое его упоминание, и берёт все
// три вида кавычек. Формы значения (`_status: { equals: … }`,
// `_status === …`, `_status: …`) различать не нужно — нарушение одно и то же.

/**
 * Написано ли значение статуса «опубликовано» руками — ЛЮБЫМ написанием.
 *
 * Общее правило проекта для значений (`lib/testSupport.ts` → `writesValue`):
 * сравнивается само значение, а не любое его упоминание, и ловятся все три
 * вида кавычек. Писать здесь свою регулярку значило бы завести ещё одно
 * «одно написание» — то есть ту же болезнь, что чинили в #1292.
 */
const writesPublishedStatus = (code: string): boolean => writesValue(code, PUBLISHED_STATUS)

describe('правило published написано в одном месте', () => {
  it('нигде, кроме владельца, значение статуса не выписано руками', () => {
    // Разрешено ровно два места:
    //   • `lib/publishedWhere.ts` — сам источник значения и отбора;
    //   • `payload-types.ts` — генерируются из коллекции, руками не правятся
    //     (там `_status?: ('draft' | 'published') | null`).
    //
    // Миграции разрешать НЕ нужно: там значение лежит внутри SQL в шаблонной
    // строке, то есть для разбора это ОДИН литерал (весь SQL), а не «published».
    // Проверено: без отдельного исключения миграции нарушениями не считаются.
    const offenders = ruleOffenders(SRC_ROOT, writesPublishedStatus, {
      allowed: [
        resolve(SRC_ROOT, 'lib/publishedWhere.ts'),
        resolve(SRC_ROOT, 'payload-types.ts'),
      ],
    })
    expect(offenders).toEqual([])
  })

  // ⚠️ ВТОРОЙ ПУТЬ ИМПОРТА (промт КАРМАНА #1385). Правило published — граница
  // «что видит посетитель», и у него должен быть ОДИН путь импорта: модуль
  // `lib/published.ts` когда-то переэкспортировал его (`PUBLISHED_WHERE`,
  // `publishedWhere`), и правило разъезжалось при первой же правке.
  //
  // Сторожа «не переэкспортировано» у владельца не было вовсе — то есть
  // переэкспорт вернулся бы молча. Проверка — общая
  // (`lib/testSupport.ts` → `reexportsRule`): знает ВСЕ формы, включая
  // звёздную (`export * from './publishedWhere'`).
  it('правило published не переэкспортируется из другого модуля', () => {
    const owner = {
      names: ['PUBLISHED_STATUS', 'PUBLISHED_WHERE', 'publishedWhere', 'isPublishedStatus'],
      module: 'publishedWhere',
    }
    const offenders = ruleOffenders(SRC_ROOT, (code) => reexportsRule(code, owner), {
      allowed: [resolve(SRC_ROOT, 'lib/publishedWhere.ts')],
    })
    expect(offenders).toEqual([])
  })
})

// ── Обход сторожа: любое написание значения — нарушение ──────────────────────
//
// Таблица примеров (линза §3, стык 28): правило проверки само проверяется —
// иначе дыра в нём живёт тихо (как и случилось: двойные кавычки проходили
// сторож молча десять раундов подряд).

describe('обход сторожа: любое написание значения «опубликовано» — нарушение', () => {
  it.each([
    // Три формы, в которых правило жило в проекте:
    ["where: { _status: { equals: 'published' } }", true],
    ["post._status === 'published'", true],
    ["{ _status: 'published' as const }", true],
    // Любые кавычки и любой порядок:
    ['where: { _status: { equals: "published" } }', true],
    ['where: { _status:{equals:"published"} }', true],
    ['where: { _status: { equals: `published` } }', true],
    ["post._status === 'Published'", false],
    ["where: { _status: { equals: 'draft' } }", false],
    // Комментарий — не код:
    ['// _status === "published"', false],
  ])('написание %s → нарушение: %s', (snippet, expected) => {
    expect(writesPublishedStatus(snippet)).toBe(expected)
  })

  it('сторож смотрит код, а не комментарий', () => {
    const file = resolve(SRC_ROOT, 'lib/publishedWhere.ts')
    expect(codeOf(file)).not.toContain('⚠️')
    expect(relPath(file, SRC_ROOT)).toBe('lib/publishedWhere.ts')
    expect(readFileSync(file, 'utf8')).toContain('⚠️')
  })
})

// ── Дыра прежнего сторожа — зафиксирована таблицей (промт КАРМАНА #1307) ────
//
// Прежний сторож искал ОДНУ форму правила. Две другие формы — те, что жили
// в приёмнике, — проходили его МОЛЧА. Таблица ниже — доказательство: на
// настоящих копиях прежний сторож отвечает «нарушения нет».
//
// Этот блок остаётся в файле намеренно: он показывает, ЧТО именно было
// плохо, и не даёт кому-то потом «упростить» сторож обратно до одной формы.

/** Прежний сторож: искал ОДНУ форму — `_status: { equals: 'published' }`. */
const writesPublishedRule = (text: string): boolean =>
  /_status\s*:\s*\{\s*equals\s*:\s*['"`]published['"`]\s*\}/.test(withoutComments(text))

describe('дыра прежнего сторожа (зафиксирована, чтобы не вернулась)', () => {
  it.each([
    // Форма, которую прежний сторож ловил:
    ["where: { _status: { equals: 'published' } }", true],
    // Настоящие копии правила в приёмнике — прежний сторож их ПРОПУСКАЛ:
    ["post._status === 'published'", false],
    ["{ _status: 'published' as const }", false],
  ])('прежний сторож на %s → ловит: %s', (snippet, expected) => {
    expect(writesPublishedRule(snippet)).toBe(expected)
  })

  it('прежний сторож ПРОПУСКАЛ обе копии правила в приёмнике', () => {
    // То самое «зелёный отчёт при красном факте», из-за которого раунд #1292
    // и переписывал сторожи: отчёт о нарушениях проверял не свойство, а одно
    // написание строки.
    expect(writesPublishedRule("post._status === 'published'")).toBe(false)
    expect(writesPublishedRule("{ _status: 'published' as const }")).toBe(false)
    // А нынешний сторож обе ловит.
    expect(writesPublishedStatus("post._status === 'published'")).toBe(true)
    expect(writesPublishedStatus("{ _status: 'published' as const }")).toBe(true)
  })
})
