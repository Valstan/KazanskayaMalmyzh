import { readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { Visitors } from '../collections/Visitors'
import { VisitorFacts } from '../collections/VisitorFacts'

import { sourceFiles, withoutComments } from '../lib/testSupport'

import { ESA_SUB_FIELD, esaSubField } from './esaSub'

// Поле «Идентификатор ЕСА (sub)» — один источник (промт КАРМАНА #1173).
//
// ⚠️ БЫЛО. Поле было объявлено руками в двух коллекциях: `visitors` (запись
// посетителя) и `visitor-facts` (факты о жителе) — два побайтно одинаковых
// блока с одинаковым именем, подписью, описанием и правилом доступа.
// Различались только два флага: у записи посетителя поле ещё и уникальное.
//
// Имя поля здесь — КОНТРАКТ, а не оформление: сервер кладёт `sub` в запись при
// обмене кода на токен ЕСА, а право «своя запись по `sub`» фильтрует по этому
// же полю. Расхождение копий молчаливое: переименование поля в одной
// коллекции не ломает сайт сразу — посетитель просто перестаёт видеть свою
// запись.
//
// Здесь проверяем и поведение (поле прежнее, побайтно), и сторож: объявление
// в коллекциях больше не пишется руками.

const SRC_ROOT = join(process.cwd(), 'src')

type EsaSubFieldShape = {
  name: string
  type: string
  label: string
  required?: boolean
  unique?: boolean
  index?: boolean
  saveToJWT?: boolean
  admin?: { readOnly?: boolean; description?: string }
  access?: { create?: unknown; update?: unknown }
}

const esaSubOf = (collection: { fields?: unknown }): EsaSubFieldShape => {
  const fields = collection.fields as { name?: string }[]
  const field = fields.find((f) => f.name === ESA_SUB_FIELD)
  if (!field) throw new Error(`поле ${ESA_SUB_FIELD} не найдено`)
  return field as unknown as EsaSubFieldShape
}

describe('поле идентификатора ЕСА', () => {
  it('прежнее: имя, тип, подпись, обязательность, индекс, подпись в админке', () => {
    const field = esaSubField() as unknown as EsaSubFieldShape
    expect(field.name).toBe(ESA_SUB_FIELD)
    expect(ESA_SUB_FIELD).toBe('esaSub')
    expect(field.type).toBe('text')
    expect(field.label).toBe('Идентификатор ЕСА (sub)')
    expect(field.required).toBe(true)
    expect(field.index).toBe(true)
    expect(field.admin?.readOnly).toBe(true)
    expect(field.admin?.description).toBe(
      'Непрозрачный идентификатор от ЕСА. Приходит только вместе с токеном.',
    )
  })

  it('запись посетителя — поле уникальное и в JWT, как было', () => {
    const field = esaSubOf(Visitors)
    expect(field.unique).toBe(true)
    expect(field.saveToJWT).toBe(true)
    expect(field.label).toBe('Идентификатор ЕСА (sub)')
    expect(field.admin?.description).toBe(
      'Непрозрачный идентификатор от ЕСА. Приходит только вместе с токеном.',
    )
  })

  it('факты о жителе — поле без уникальности и без JWT, как было', () => {
    const field = esaSubOf(VisitorFacts)
    expect(field.unique).toBeUndefined()
    expect(field.saveToJWT).toBeUndefined()
    expect(field.label).toBe('Идентификатор ЕСА (sub)')
    expect(field.admin?.description).toBe(
      'Непрозрачный идентификатор от ЕСА. Приходит только вместе с токеном.',
    )
  })

  it('обе коллекции объявляют поле ОДИНАКОВО (кроме двух флагов)', () => {
    const visitors = esaSubOf(Visitors)
    const facts = esaSubOf(VisitorFacts)
    expect(facts.name).toBe(visitors.name)
    expect(facts.type).toBe(visitors.type)
    expect(facts.label).toBe(visitors.label)
    expect(facts.required).toBe(visitors.required)
    expect(facts.index).toBe(visitors.index)
    expect(facts.admin).toEqual(visitors.admin)
    expect(Object.keys(facts.access ?? {})).toEqual(Object.keys(visitors.access ?? {}))
  })

  it('СТОРОЖ: в коллекциях поле не объявляется руками', () => {
    const offenders: string[] = []
    for (const name of ['Visitors.ts', 'VisitorFacts.ts']) {
      const text = readFileSync(join(SRC_ROOT, 'collections', name), 'utf8')
      if (text.includes(`name: '${ESA_SUB_FIELD}'`)) {
        offenders.push(`${name}: поле объявлено руками`)
      }
      if (!text.includes('esaSubField(')) {
        offenders.push(`${name}: общий хелпер не взят`)
      }
    }
    expect(offenders).toEqual([])
  })
})

// ── Сторож: имя поля — КОНТРАКТ, и в рантайме оно руками не пишется ─────────
//
// ⚠️ ЧЕМ ЗАКРЫТО #1173, А ЧЕМ НЕ ЗАКРЫТО. Раунд #1173 (04.12) свел ОБЪЯВЛЕНИЕ
// поля к одному месту (`fields/esaSub.ts` → `esaSubField()`, имя —
// `ESA_SUB_FIELD`): два коллекции были два побайтно одинаковых блока. Но имя
// поля — это не оформление, а КОНТРАКТ, и в РАНТАЙМЕ оно осталось написанным
// руками ещё в шести местах:
//
//   • `access/ownRecord.ts` — правило доступа «своя запись по `sub`»;
//   • `lib/profile.ts` — запись факта, поиск записи посетителя, типы
//     `VisitorFactRow` и `VisitorStore`, создание записи посетителя.
//
// ⚠️ ЧЕМ ЭТО ОПЛАЧЕНО. Разъезд здесь МОЛЧАЛИВЫЙ, и это написано в самом
// `fields/esaSub.ts`: правило доступа фильтрует по имени поля, поэтому при
// переименовании поля в коллекции правило продолжает фильтровать по старому
// имени — запрос просто «не находит ничего», и посетитель МОЛЧА перестаёт
// видеть свою запись. Ни ошибки, ни записи в журнале: ровно тот класс «ошибка,
// которую глотают молча».
//
// Сторож ловит не одно написание, а ФАКТ: имя поля встречается в коде как
// имя поля (строкой, ключом объекта или сокращённой записью). Комментарии не в
// счёт — сторож смотрит код, а не текст (промт КАРМАНА #1188).

/**
 * Встречается ли в коде имя поля идентификатора ЕСА — как имя ПОЛЯ.
 *
 * Ловим три написания (копия правила может быть написана по-разному):
 *   • строкой — `'esaSub'` / `"esaSub"` (ключ объекта или элемент массива);
 *   • идентификатором с двоеточием — `esaSub: …` (ключ объекта);
 *   • сокращённой записью — `{ esaSub }` / `{ esaSub, … }`.
 */
const usesEsaSubFieldName = (text: string): boolean => {
  const code = withoutComments(text)
  if (/['"]esaSub['"]/.test(code)) return true
  if (/(^|[{,\s])esaSub\s*:/.test(code)) return true
  if (/[{,]\s*esaSub\s*[,}]/.test(code)) return true
  return false
}

describe('сторож: имя поля идентификатора ЕСА — один источник', () => {
  it('вне fields/esaSub.ts имя поля руками не пишется', () => {
    // Разрешено ровно три места:
    //   • `fields/esaSub.ts` — сам источник имени (константа + объявление);
    //   • `payload-types.ts` — генерируются из коллекции, руками не правятся;
    //   • миграции — это схема БД (там колонка зовётся `esa_sub`), её не
    //     переписывают: прод-миграции — по слову владельца (#017).
    const allowed = new Set([
      resolve(SRC_ROOT, 'fields/esaSub.ts'),
      resolve(SRC_ROOT, 'payload-types.ts'),
    ])
    const offenders = sourceFiles(SRC_ROOT)
      .filter((file) => !allowed.has(file))
      .filter((file) => !file.includes(`${join('src', 'migrations')}`))
      .filter((file) => usesEsaSubFieldName(readFileSync(file, 'utf8')))
      .map((file) => relative(SRC_ROOT, file).split('\\').join('/'))
    expect(offenders).toEqual([])
  })
})
