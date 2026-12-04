import { readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { VisitorFacts } from '../collections/VisitorFacts'
import { payloadServerField } from '../access/payloadServerField'
import { FACT_SOURCE_SELF } from '../lib/facts'
import { sourceFiles, withoutComments } from '../lib/testSupport'

import { ESA_SUB_FIELD } from './esaSub'
import {
  VISITOR_FACT_KEY_FIELD,
  VISITOR_FACT_SOURCE_FIELD,
  VISITOR_FACT_VALUE_FIELD,
  VISITOR_FACT_VERIFIED_AT_FIELD,
  visitorFactKeyField,
  visitorFactSourceField,
  visitorFactValueField,
  visitorFactVerifiedAtField,
} from './visitorFacts'

// Поля коллекции `visitor-facts` — один источник (промт КАРМАНА #1211, хвост
// раунда).
//
// ⚠️ БЫЛО. Четыре поля факта (`factKey`, `value`, `source`, `verifiedAt`) были
// объявлены руками прямо в коллекции, а их имена жили ещё и в рантайме руками:
// запись факта, отбор строк, сортировка, тип строки, чтение подписи.
//
// ⚠️ ЧЕМ ЭТО ОПЛАЧЕНО. Имя поля — контракт, а не оформление: сервер кладёт в
// него значение, а читающий код ищет его по имени. Расхождение МОЛЧАЛИВОЕ:
// переименование поля не роняет сайт — оно тихо меняет смысл:
//
//   • `factKey` — вопрос перестаёт попадать в «заданные», и факт ПРОПАДАЕТ из
//     профиля;
//   • `value` — в форме правки открывается пустое значение;
//   • `verifiedAt` — подпись «подтверждено» тихо превращается в «по вашим
//     данным»;
//   • `source` — подпись «по вашим данным» тихо превращается в «источник не
//     указан».
//
// Здесь проверяем и поведение (объявления прежние, побайтно), и сторожа: имя
// поля руками не пишется.

const SRC_ROOT = join(process.cwd(), 'src')

/** Имена полей факта — как их видит коллекция. */
const FACT_FIELD_NAMES = [
  VISITOR_FACT_KEY_FIELD,
  VISITOR_FACT_VALUE_FIELD,
  VISITOR_FACT_SOURCE_FIELD,
  VISITOR_FACT_VERIFIED_AT_FIELD,
]

/**
 * Написано ли в коде имя поля — как имя ПОЛЯ.
 *
 * Ловим три написания (копия правила может быть написана по-разному):
 *   • строкой — `'value'` / `"value"` (ключ объекта или элемент массива);
 *   • ключом объекта — `value: …` (в том числе в типах и в разборе аргументов);
 *   • сокращённой записью — `{ value }` / `{ value, … }`.
 *
 * Обращение к полю типизированного объекта (`row.factKey`, `fact.source`) под
 * правило НЕ подпадает: там имя проверяет компилятор, потому что тип строки
 * выведен из тех же констант (`fields/visitorFacts.ts` → `VisitorFactFields`).
 */
const writesFieldName = (text: string, name: string): boolean => {
  const code = withoutComments(text)
  if (new RegExp(`['"]${name}['"]`).test(code)) return true
  if (new RegExp(`(^|[{,\\s])${name}\\s*:`).test(code)) return true
  if (new RegExp(`[{,]\\s*${name}\\s*[,}]`).test(code)) return true
  return false
}

/** Файл читается как текст — без комментариев. */
const codeOf = (file: string): string => withoutComments(readFileSync(file, 'utf8'))

/** Относительный путь файла — как в отчёте сторожа. */
const rel = (file: string): string => relative(SRC_ROOT, file).split('\\').join('/')

describe('поля факта о жителе', () => {
  it('прежнее: вопрос — имя, тип, подпись, обязательность, индекс, админка, доступ', () => {
    const field = visitorFactKeyField() as unknown as {
      name: string
      type: string
      label: string
      required?: boolean
      index?: boolean
      admin?: { readOnly?: boolean; description?: string }
      access?: { create?: unknown; update?: unknown }
    }
    expect(field.name).toBe(VISITOR_FACT_KEY_FIELD)
    expect(VISITOR_FACT_KEY_FIELD).toBe('factKey')
    expect(field.type).toBe('text')
    expect(field.label).toBe('Вопрос')
    expect(field.required).toBe(true)
    expect(field.index).toBe(true)
    expect(field.admin?.readOnly).toBe(true)
    expect(field.admin?.description).toBe(
      'Ключ из закрытого набора вопросов (см. `lib/facts.ts`). Новый вопрос — это новая строка в реестре, а не произвольный текст.',
    )
    expect(Object.keys(field.access ?? {})).toEqual(['create', 'update'])
  })

  it('прежнее: значение — имя, тип, подпись, обязательность, админка', () => {
    const field = visitorFactValueField() as unknown as {
      name: string
      type: string
      label: string
      required?: boolean
      admin?: { description?: string }
    }
    expect(field.name).toBe(VISITOR_FACT_VALUE_FIELD)
    expect(VISITOR_FACT_VALUE_FIELD).toBe('value')
    expect(field.type).toBe('text')
    expect(field.label).toBe('Значение')
    expect(field.required).toBe(true)
    expect(field.admin?.description).toBe(
      'Значение в том виде, в каком его дал житель; смысл разбирает `lib/facts.ts`.',
    )
  })

  it('прежнее: источник — имя, тип, подпись, обязательность, значение по умолчанию, доступ', () => {
    const field = visitorFactSourceField({ defaultValue: FACT_SOURCE_SELF }) as unknown as {
      name: string
      type: string
      label: string
      required?: boolean
      defaultValue?: string
      admin?: { readOnly?: boolean; description?: string }
      access?: { update?: unknown }
    }
    expect(field.name).toBe(VISITOR_FACT_SOURCE_FIELD)
    expect(VISITOR_FACT_SOURCE_FIELD).toBe('source')
    expect(field.type).toBe('text')
    expect(field.label).toBe('Источник')
    expect(field.required).toBe(true)
    // Значение — из общего места (`lib/facts.ts` → `FACT_SOURCE_SELF`).
    expect(field.defaultValue).toBe(FACT_SOURCE_SELF)
    expect(field.defaultValue).toBe('self')
    expect(field.admin?.readOnly).toBe(true)
    expect(Object.keys(field.access ?? {})).toEqual(['update'])
  })

  it('прежнее: подтверждено — имя, тип, подпись, админка, доступ', () => {
    const field = visitorFactVerifiedAtField() as unknown as {
      name: string
      type: string
      label: string
      admin?: { readOnly?: boolean; description?: string }
      access?: { update?: unknown }
    }
    expect(field.name).toBe(VISITOR_FACT_VERIFIED_AT_FIELD)
    expect(VISITOR_FACT_VERIFIED_AT_FIELD).toBe('verifiedAt')
    expect(field.type).toBe('date')
    expect(field.label).toBe('Подтверждено')
    expect(field.admin?.readOnly).toBe(true)
    expect(Object.keys(field.access ?? {})).toEqual(['update'])
  })

  it('коллекция объявляет все поля и в прежнем порядке', () => {
    const fields = VisitorFacts.fields as { name?: string }[]
    expect(fields.map((f) => f.name)).toEqual([ESA_SUB_FIELD, ...FACT_FIELD_NAMES])
  })

  // Побайтная сверка «старое vs новое»: объявления, написанные руками ДО
  // раунда, и объявления из общего модуля — один и тот же объект. Если поле
  // поменяет форму (тип, подпись, обязательность, доступ), сверка станет
  // красной — то есть «безопасное обслуживание» не станет сменой поведения.
  it('прежнее: объявления полей — побайтно как были', () => {
    expect(visitorFactKeyField()).toEqual({
      name: 'factKey',
      type: 'text',
      label: 'Вопрос',
      required: true,
      index: true,
      admin: {
        readOnly: true,
        description:
          'Ключ из закрытого набора вопросов (см. `lib/facts.ts`). Новый вопрос — это новая строка в реестре, а не произвольный текст.',
      },
      access: { create: payloadServerField, update: payloadServerField },
    })

    expect(visitorFactValueField()).toEqual({
      name: 'value',
      type: 'text',
      label: 'Значение',
      required: true,
      admin: {
        description: 'Значение в том виде, в каком его дал житель; смысл разбирает `lib/facts.ts`.',
      },
    })

    expect(visitorFactSourceField({ defaultValue: FACT_SOURCE_SELF })).toEqual({
      name: 'source',
      type: 'text',
      label: 'Источник',
      required: true,
      defaultValue: 'self',
      admin: {
        readOnly: true,
        description:
          "`self` — житель назвал сам; `doc:<ref>` — документ; `import:<ref>` — ведомство.",
      },
      access: { update: payloadServerField },
    })

    expect(visitorFactVerifiedAtField()).toEqual({
      name: 'verifiedAt',
      type: 'date',
      label: 'Подтверждено',
      admin: {
        readOnly: true,
        description:
          'Проставляется источником. Пусто ⇒ факт «по вашим данным»: он меняет формулировку ответа, но не даёт обещаний.',
      },
      access: { update: payloadServerField },
    })
  })

  it('СТОРОЖ: в коллекции поле факта не объявляется руками', () => {
    const text = readFileSync(join(SRC_ROOT, 'collections', 'VisitorFacts.ts'), 'utf8')
    const offenders: string[] = []
    for (const name of FACT_FIELD_NAMES) {
      if (text.includes(`name: '${name}'`)) offenders.push(`${name}: поле объявлено руками`)
    }
    for (const helper of [
      'visitorFactKeyField(',
      'visitorFactValueField(',
      'visitorFactSourceField(',
      'visitorFactVerifiedAtField(',
    ]) {
      if (!text.includes(helper)) offenders.push(`${helper}: общий хелпер не взят`)
    }
    expect(offenders).toEqual([])
  })
})

// ── Сторож: имя поля — КОНТРАКТ, и в рантайме оно руками не пишется ─────────
//
// ⚠️ ДВА ПРАВИЛА, А НЕ ОДНО, И РАЗНЫЕ ИМЕНА ДЛЯ НИХ.
//
// Имена `factKey` и `verifiedAt` встречаются в проекте ТОЛЬКО здесь — значит
// правило может быть строгим и общим: ни один исходник, кроме владельца, не
// пишет их руками.
//
// Имена `value` и `source` — ОБЫЧНЫЕ: `value` есть у реквизита вопроса, у
// реквизита HTML-поля и у коллекции `posts` (`source` — группа), у
// `subscribers` (`source` — текст). Запретить их по всему проекту — значит
// запретить чужой код. Поэтому для них правило УЗКОЕ: в файлах, которые
// работают с коллекцией `visitor-facts`, эти имена руками не пишутся.
//
// И в том, и в другом случае сторож смотрит КОД, а не комментарий
// (`lib/testSupport.ts` → `withoutComments`): упоминание имени поля в
// комментарии — это описание правила, а не его копия.

describe('сторож: имя поля факта — один источник', () => {
  it('вне fields/visitorFacts.ts уникальное имя поля руками не пишется', () => {
    // Разрешено ровно три места:
    //   • `fields/visitorFacts.ts` — сам источник имён (константы + объявления);
    //   • `payload-types.ts` — генерируются из коллекции, руками не правятся;
    //   • миграции — это схема БД (там колонки в змеином регистре), её не
    //     переписывают: прод-миграции — по слову владельца (#017).
    const allowed = new Set([
      resolve(SRC_ROOT, 'fields', 'visitorFacts.ts'),
      resolve(SRC_ROOT, 'payload-types.ts'),
    ])
    const offenders = sourceFiles(SRC_ROOT)
      .filter((file) => !allowed.has(file))
      .filter((file) => !file.includes(`${join('src', 'migrations')}`))
      .filter((file) =>
        [VISITOR_FACT_KEY_FIELD, VISITOR_FACT_VERIFIED_AT_FIELD].some((name) =>
          writesFieldName(codeOf(file), name),
        ),
      )
      .map(rel)
    expect(offenders).toEqual([])
  })

  it('в файлах коллекции `value` и `source` руками не пишутся', () => {
    // Кто работает с коллекцией — тот и должен брать имена из владельца.
    // Множество «работающих с коллекцией» выводится из самого слага: файл,
    // который упоминает `visitor-facts`, работает с этой коллекцией.
    const offenders = sourceFiles(SRC_ROOT)
      .filter((file) => !file.includes(`${join('src', 'migrations')}`))
      .filter((file) => file !== resolve(SRC_ROOT, 'fields', 'visitorFacts.ts'))
      .filter((file) => file !== resolve(SRC_ROOT, 'payload-types.ts'))
      .filter((file) => codeOf(file).includes(`'visitor-facts'`))
      .filter((file) =>
        [VISITOR_FACT_VALUE_FIELD, VISITOR_FACT_SOURCE_FIELD].some((name) =>
          writesFieldName(codeOf(file), name),
        ),
      )
      .map(rel)
    expect(offenders).toEqual([])
  })
})
