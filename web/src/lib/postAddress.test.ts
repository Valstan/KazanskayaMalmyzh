import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { postAddress, postHref, postIdFromAddress, postPath } from './postAddress'
import { codeOf, importsModule, reexportsRule, ruleOffenders } from './testSupport'

// Адрес материала — один источник.
//
// ⚠️ ЧТО ЗДЕСЯ ЛОВИМ (промт КАРМАНА #1279, замер 05.12). Правило «как
// адресоваться материалу» было написано **дважды**: в `lib/posts.ts`
// (`postAddress` — слаг, а если его нет — id) и в `hooks/revalidate.ts`
// (`docPath`/`previousDocPath` — **только слаг**). Копии разошлись, и разъезд
// был МОЛЧАЛИВЫМ: материал без слага (записи, созданные до правки поля слага)
// адресуется по id, и `/news/<id>` **открывается** (`findPostBySlug` этот путь
// умеет), — но при правке такого материала его страница **не сбрасывала кэш**:
// `docPath` отдавал `null`, то есть сброс кэша просто не знал про такой адрес.
// Ни ошибки, ни записи в журнале.
//
// Плюс путь к материалу собирался руками ещё в трёх местах: canonical на
// странице материала, две ссылки в ленте, — и обратное правило «адрес → id»
// жило в `lib/posts.ts`. Теперь всё это — здесь.

const SRC_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OWNER = resolve(SRC_ROOT, 'lib/postAddress.ts')

describe('адрес материала', () => {
  it('слаг — как есть', () => {
    expect(postAddress({ id: 1, slug: 'zagolovok' })).toBe('zagolovok')
  })

  it('пустой слаг — id, а не пустой адрес', () => {
    expect(postAddress({ id: 1, slug: '' })).toBe('1')
    expect(postAddress({ id: 1, slug: null })).toBe('1')
    expect(postAddress({ id: 1, slug: undefined })).toBe('1')
  })

  it('числовой адрес — id, не-числовой — нет', () => {
    expect(postIdFromAddress('5')).toBe(5)
    expect(postIdFromAddress('abc')).toBeNull()
    expect(postIdFromAddress('')).toBeNull()
    expect(postIdFromAddress('-1')).toBeNull()
    expect(postIdFromAddress('1.5')).toBeNull()
  })
})

describe('путь и ссылка на материал', () => {
  it('путь — слаг', () => {
    expect(postPath({ id: 1, slug: 'zagolovok' })).toBe('/news/zagolovok')
  })

  it('путь без слага — id: адрес такой же, как его открывает страница', () => {
    // Записи, созданные ДО правки поля слага: адрес — id, и `/news/<id>`
    // открывается (`findPostBySlug` → `postIdFromAddress`).
    expect(postPath({ id: 7, slug: '' })).toBe('/news/7')
    expect(postPath({ id: 7, slug: null })).toBe('/news/7')
  })

  it('адреса нет — пути нет (сбрасывать нечего)', () => {
    expect(postPath({})).toBeNull()
    expect(postPath({ slug: '' })).toBeNull()
  })

  it('ссылка закодирована: кириллический слаг — percent-кодированный', () => {
    expect(postHref('новость')).toBe('/news/%D0%BD%D0%BE%D0%B2%D0%BE%D1%81%D1%82%D1%8C')
    expect(postHref('zagolovok')).toBe('/news/zagolovok')
  })

  // ⚠️ ПОБАЙТНАЯ СВЕРКА «СТАРОЕ vs НОВОЕ». Прежние места писали путь и ссылку
  // руками: `/news/${postAddress(post)}` (canonical страницы материала) и
  // `/news/${encodeURIComponent(p.slug)}` (две ссылки в ленте). Формат вывода
  // должен совпасть символ в символ — иначе это не «рефакторинг с тем же
  // поведением», а смена адресов.
  it('путь и ссылка — символ в символ как прежде', () => {
    const post = { id: 1, slug: 'zagolovok' }
    expect(postPath(post)).toBe(`/news/${post.slug}`)
    expect(postHref(postAddress(post))).toBe(`/news/${encodeURIComponent(post.slug)}`)
  })
})

// ── Сторож: правило адреса — в одном месте ───────────────────────────────────
//
// ⚠️ ЗАЧЕМ. Правило, написанное дважды, разъезжается при первой же правке:
// адрес материала и путь к нему — это ОДИН контракт, а не два. Сторож ловит
// обе половины: и «путь собран руками», и «правило переэкспортировано» (второй
// путь импорта — та же болезнь, что закрывали для рубрик в #1145).
//
// ⚠️ ФОРМЫ ПРАВИЛА — ИЗ ОБЩЕГО МЕСТА (промт КАРМАНА #1385, замер 05.12).
// Прежние проверки были написаны здесь своими копиями, и каждая знала свою одну
// форму:
//
//   • «не переэкспортировано» — знала `export const postPath = …` и
//     `export { postPath }`, а ЗВЁЗДНЫЙ переэкспорт `export * from
//     './postAddress'` проходил МОЛЧА: отчёт зелёный при красном факте;
//   • «потребитель берёт правило из владельца» — читала СЫРОЙ исходник
//     (`readFileSync`), и упоминание импорта в КОММЕНТАРИИ считалось импортом
//     (файл без всякого импорта проходил как добросовестный потребитель), а
//     знала только ОДИНАРНЫЕ кавычки (`from '…'`) — то есть честный импорт в
//     двойных считался ОТСУТСТВИЕМ импорта.
//
// Теперь обе проверки — общие правила (`lib/testSupport.ts` → `reexportsRule`,
// `importsModule`): «как читать файл» и «как выглядит нарушение» решает владелец
// правил, а не каждый сторож.

/** Владелец правила адреса — для сторожа «второго пути импорта». */
const ADDRESS_OWNER = {
  names: ['postAddress', 'postPath', 'postHref', 'postIdFromAddress'],
  module: 'postAddress',
}

describe('адрес материала — в одном месте', () => {
  it('путь к материалу не собирается руками вне lib/postAddress.ts', () => {
    const offenders = ruleOffenders(SRC_ROOT, (code) => /\/news\//.test(code), {
      allowed: [OWNER],
    })
    expect(offenders).toEqual([])
  })

  it('правило адреса не переэкспортируется из другого модуля', () => {
    const offenders = ruleOffenders(SRC_ROOT, (code) => reexportsRule(code, ADDRESS_OWNER), {
      allowed: [OWNER],
    })
    expect(offenders).toEqual([])
  })

  it('потребители берут правило из lib/postAddress.ts', () => {
    const consumers = [
      'lib/posts.ts',
      'hooks/revalidate.ts',
      'app/(frontend)/news/[slug]/page.tsx',
      'app/(frontend)/_components/PostCardList.tsx',
    ]
    const offenders = consumers.filter((file) => !importsModule(codeOf(resolve(SRC_ROOT, file)), 'postAddress'))
    expect(offenders).toEqual([])
  })
})
