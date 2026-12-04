import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { Visitors } from '../collections/Visitors'
import { VisitorFacts } from '../collections/VisitorFacts'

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
