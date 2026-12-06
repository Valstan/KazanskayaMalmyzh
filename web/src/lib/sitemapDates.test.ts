import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import {
  collectFreshness,
  dateFromUpdatedAt,
  mapUpdatedAt,
  maxUpdatedAt,
  type SitemapReader,
} from './sitemapDates'
import { codeOf, relPath, ruleOffenders, withoutComments } from './testSupport'

// Дата свежести страницы (lastmod карты сайта) — правило ОДНО.
//
// ⚠️ ЧТО ЗДЕСЬ ЛОВИМ (промт КАРМАНА #1411). Карта сайта разбирала `updatedAt`
// СВОИМ кодом — `new Date(updatedAt)`, — мимо общего правила разбора даты
// (`lib/datetime.ts` → `parseDateMs`: «пустое и неразбираемое — это ОТСУТСТВИЕ
// даты, а не „нулевое время“»).
//
// `new Date('мусор')` — это ОБЪЕКТ `Date`, у которого `getTime()` → `NaN`. То
// есть контракт «`Date | null`» был нарушен: вместо `null` (даты нет)
// возвращался объект, который проходит `instanceof Date`, но не означает ни
// одного момента времени. Дальше — две поломки, обе МОЛЧАЛИВЫЕ:
//
//   • `lastmod` уходил в карту как «некорректная дата», а Next при
//     сериализации зовёт `toISOString()` (next 16.4.5,
//     `dist/build/webpack/loaders/metadata/resolve-route-data.js:153`) — на
//     «некорректной дате» это бросает `RangeError: Invalid time value`, то
//     есть `/sitemap.xml` отдавал 500;
//   • `latestOf` сравнивал даты через `getTime()`, а `NaN >= NaN` — это
//     `false`: «некорректная дата» ПРОИГРЫВАЛА настоящей, и карта отдавала
//     дату другого раздела вместо «даты нет».

const SRC_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const SITEMAP_DATES_OWNER = resolve(SRC_ROOT, 'lib/sitemapDates.ts')

const ISO = '2026-09-30T10:00:00.000Z'

describe('дата свежести из updatedAt', () => {
  it('настоящая дата — та же самая', () => {
    const date = dateFromUpdatedAt(ISO)
    expect(date).not.toBeNull()
    expect(date?.toISOString()).toBe(ISO)
  })

  // ⚠️ КЛЮЧЕВОЙ КРАСНЫЙ ТЕСТ: на прежнем коде здесь был `new Date(raw)`, и
  // неразбираемое значение давало НЕ `null`, а «некорректную дату» — объект,
  // который проходит `instanceof Date`. Теперь это отсутствие даты.
  it('неразбираемое — отсутствие даты, а не «некорректная дата»', () => {
    expect(dateFromUpdatedAt('вчера')).toBeNull()
    expect(dateFromUpdatedAt('2026-13-40')).toBeNull()
    expect(dateFromUpdatedAt('')).toBeNull()
  })

  it('не строка — отсутствие даты', () => {
    expect(dateFromUpdatedAt(null)).toBeNull()
    expect(dateFromUpdatedAt(undefined)).toBeNull()
    expect(dateFromUpdatedAt(1234567890)).toBeNull()
    expect(dateFromUpdatedAt({})).toBeNull()
  })

  // Цена дефекта — зафиксирована фактом: именно так «некорректная дата» и
  // роняла карту сайта.
  it('цена дефекта: на «некорректной дате» toISOString бросает', () => {
    const broken = new Date('вчера')
    expect(broken instanceof Date).toBe(true)
    expect(() => broken.toISOString()).toThrow(RangeError)
  })
})

// ── Чтение дат: одна обойма на всю БД ────────────────────────────────────────

const readerOf = (docs: { updatedAt?: unknown }[], globalValue: { updatedAt?: unknown } | null = null): SitemapReader => ({
  find: async () => ({ docs }),
  findGlobal: async () => globalValue,
})

describe('свежесть опубликованной коллекции', () => {
  it('берёт max updatedAt и отбор published', async () => {
    const seen: unknown[] = []
    const reader: SitemapReader = {
      find: async (args) => {
        seen.push(args)
        return { docs: [{ updatedAt: ISO }] }
      },
      findGlobal: async () => null,
    }
    const date = await maxUpdatedAt(reader, 'events')
    expect(date?.toISOString()).toBe(ISO)
    expect(seen).toHaveLength(1)
    const args = seen[0] as { where: unknown; sort: string; limit: number; depth: number }
    expect(args.where).toEqual({ _status: { equals: 'published' } })
    expect(args.sort).toBe('-updatedAt')
    expect(args.limit).toBe(1)
    expect(args.depth).toBe(0)
  })

  it('нет записей — даты нет', async () => {
    expect(await maxUpdatedAt(readerOf([]), 'posts')).toBeNull()
  })

  it('неразбираемая дата в базе — даты нет (а не «некорректная дата»)', async () => {
    expect(await maxUpdatedAt(readerOf([{ updatedAt: 'вчера' }]), 'gallery')).toBeNull()
  })

  it('отказ БД — даты нет, а не поломка карты', async () => {
    const reader: SitemapReader = {
      find: async () => {
        throw new Error('база лежит')
      },
      findGlobal: async () => null,
    }
    expect(await maxUpdatedAt(reader, 'events')).toBeNull()
  })
})

describe('свежесть глобала карты', () => {
  it('берёт updatedAt глобала', async () => {
    const date = await mapUpdatedAt(readerOf([], { updatedAt: ISO }))
    expect(date?.toISOString()).toBe(ISO)
  })

  it('глобала нет — даты нет', async () => {
    expect(await mapUpdatedAt(readerOf([], null))).toBeNull()
  })

  it('отказ — даты нет', async () => {
    const reader: SitemapReader = {
      find: async () => ({ docs: [] }),
      findGlobal: async () => {
        throw new Error('база лежит')
      },
    }
    expect(await mapUpdatedAt(reader)).toBeNull()
  })
})

describe('даты свежести — с одной обоймой', () => {
  it('все четыре источника собираются вместе', async () => {
    const dates = await collectFreshness(readerOf([{ updatedAt: ISO }], { updatedAt: ISO }))
    expect(dates.events?.toISOString()).toBe(ISO)
    expect(dates.posts?.toISOString()).toBe(ISO)
    expect(dates.map?.toISOString()).toBe(ISO)
    expect(dates.gallery?.toISOString()).toBe(ISO)
  })

  it('негодные даты не попадают в карту', async () => {
    const dates = await collectFreshness(readerOf([{ updatedAt: 'вчера' }], { updatedAt: 'позавчера' }))
    expect(dates.events).toBeNull()
    expect(dates.posts).toBeNull()
    expect(dates.map).toBeNull()
    expect(dates.gallery).toBeNull()
  })
})

// ── Сторож: дата свежести читается одним модулем ───────────────────────────
//
// ⚠️ ЗАЧЕМ СТОРОЖ. Правило «дата из БД — это либо разобранная по правилу дата,
// либо её нет» — контракт, и разъезд по нему МОЛЧАЛИВЫЙ: «некорректная дата»
// не падает сразу, она молча выигрывает сравнение или роняет сериализацию.
//
// Сторож ловит ФАКТ, а не написание: файл, который знает про `updatedAt`, не
// разбирает дату сам (`new Date(...)`), а берёт её у владельца.
//
// ⚠️ ПРАВИЛО ЧТЕНИЯ — ИЗ ОБЩЕГО МЕСТА (промт КАРМАНА #1292): обход и путь в
// отчёте — из `lib/testSupport.ts` (`ruleOffenders`, `relPath`), а комментарии
// сняты (`withoutComments`), то есть упоминание правила в комментарии
// нарушением не считается.

describe('сторож: дата свежести читается одним модулем', () => {
  it('файл, который знает про updatedAt, не разбирает дату сам', () => {
    const offenders = ruleOffenders(
      SRC_ROOT,
      (code) => /\bupdatedAt\b/.test(code) && /\bnew\s+Date\s*\(/.test(code),
      { allowed: [SITEMAP_DATES_OWNER] },
    )
    expect(offenders).toEqual([])
  })

  it('владелец берёт разбор у общего правила (parseDateMs)', () => {
    expect(codeOf(SITEMAP_DATES_OWNER)).toMatch(/parseDateMs\s*\(/)
  })

  it('никакой другой файл не упоминает владельца дат', () => {
    const offenders = ruleOffenders(
      SRC_ROOT,
      (code) => /\bdateFromUpdatedAt\b/.test(code),
      { allowed: [SITEMAP_DATES_OWNER] },
    )
    expect(offenders).toEqual([])
  })
})

// ── Обход сторожа: нарушение ловится в любом написании ───────────────────────
//
// Таблица примеров (линза §3, стык 28): правило проверки само проверяется —
// иначе дыра в нём живёт тихо.

const detectsFreshnessCopy = (snippet: string): boolean =>
  /\bupdatedAt\b/.test(withoutComments(snippet)) && /\bnew\s+Date\s*\(/.test(withoutComments(snippet))

describe('обход сторожа: нарушение ловится в любом написании', () => {
  it.each([
    ['const d = new Date(doc.updatedAt)', true],
    ['const d = new Date(doc.updatedAt as string)', true],
    ['const updatedAt = doc.updatedAt; const d = new Date(updatedAt)', true],
    ['const d = new Date(doc.createdAt)', false],
    ['const d = new Date(doc.updatedAt === undefined ? null : doc.updatedAt)', true],
    ['// const d = new Date(doc.updatedAt)', false],
  ])('написание %s → нарушение: %s', (snippet, expected) => {
    expect(detectsFreshnessCopy(snippet)).toBe(expected)
  })

  it('путь файла в отчёте — со слешами', () => {
    expect(relPath(resolve(SRC_ROOT, 'lib/sitemapDates.ts'), SRC_ROOT)).toBe('lib/sitemapDates.ts')
  })
})
