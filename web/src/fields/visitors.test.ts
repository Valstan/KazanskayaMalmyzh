import { join, resolve } from 'node:path'
import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { payloadServerField } from '../access/payloadServerField'
import { Visitors } from '../collections/Visitors'
import {
  codeOf,
  fieldDeclarationOffenders,
  mentionsCollection,
  relPath,
  sourceFiles,
  writesFieldName,
} from '../lib/testSupport'

import { ESA_SUB_FIELD } from './esaSub'
import {
  VISITOR_LAST_SEEN_FIELD,
  VISITOR_SUBSCRIBED_FIELD,
  VISITOR_UNSUBSCRIBED_AT_FIELD,
  visitorLastSeenField,
  visitorSubscribedField,
  visitorUnsubscribedAtField,
} from './visitors'

// Серверные поля записи посетителя — один источник (промт КАРМАНА #1232).
//
// ⚠️ БЫЛО. Три поля записи посетителя (`subscribed`, `unsubscribedAt`,
// `lastSeenAt`) были объявлены руками прямо в коллекции
// `collections/Visitors.ts`, а имя поля «Последний вход» жило ещё и в рантайме
// руками: тело записи при создании записи посетителя и тело записи при
// обновлении (`lib/profile.ts` → `touchVisitor`).
//
// ⚠️ ЧЕМ ЭТО ОПЛАЧЕНО. Имя поля — контракт, а не оформление: сервер кладёт в
// него значение, а по нему считается ретеншн. Расхождение МОЛЧАЛИВОЕ: поле
// «Последний вход» НЕ `required` и не участвует ни в одном отборе, то есть
// Payload неизвестное свойство не пишет, а не отвергает. Переименование поля
// не роняет сайт — отметка «последний вход» просто перестаёт обновляться, и ни
// ошибки, ни записи в журнале.
//
// Здесь проверяем и поведение (объявления прежние, побайтно), и сторожа: имя
// поля руками не пишется.

const SRC_ROOT = join(process.cwd(), 'src')

// ⚠️ ПРАВИЛО ЧТЕНИЯ — ИЗ ОБЩЕГО МЕСТА (промт КАРМАНА #1292). Раньше здесь были
// свои копии `codeOf` и `rel` — копии одного и того же правила, что и в
// `lib/testSupport.ts` (см. там про дыру с `//` внутри строкового литерала).

describe('серверные поля записи посетителя', () => {
  it('прежнее: подписан на новости — имя, тип, подпись, значение по умолчанию, доступ', () => {
    const field = visitorSubscribedField() as unknown as {
      name: string
      type: string
      label: string
      defaultValue?: boolean
      access?: { update?: unknown }
    }
    expect(field.name).toBe(VISITOR_SUBSCRIBED_FIELD)
    expect(VISITOR_SUBSCRIBED_FIELD).toBe('subscribed')
    expect(field.type).toBe('checkbox')
    expect(field.label).toBe('Подписан на новости')
    expect(field.defaultValue).toBe(false)
    expect(Object.keys(field.access ?? {})).toEqual(['update'])
  })

  it('прежнее: отписка — имя, тип, подпись, админка, доступ', () => {
    const field = visitorUnsubscribedAtField() as unknown as {
      name: string
      type: string
      label: string
      admin?: { readOnly?: boolean; description?: string }
      access?: { update?: unknown }
    }
    expect(field.name).toBe(VISITOR_UNSUBSCRIBED_AT_FIELD)
    expect(VISITOR_UNSUBSCRIBED_AT_FIELD).toBe('unsubscribedAt')
    expect(field.type).toBe('date')
    expect(field.label).toBe('Отписка')
    expect(field.admin?.readOnly).toBe(true)
    expect(field.admin?.description).toBe(
      'Проставляется сервером, вручную не правится. Ретеншн — 12 месяцев с последнего входа.',
    )
    expect(Object.keys(field.access ?? {})).toEqual(['update'])
  })

  it('прежнее: последний вход — имя, тип, подпись, админка, доступ', () => {
    const field = visitorLastSeenField() as unknown as {
      name: string
      type: string
      label: string
      admin?: { readOnly?: boolean }
      access?: { update?: unknown }
    }
    expect(field.name).toBe(VISITOR_LAST_SEEN_FIELD)
    expect(VISITOR_LAST_SEEN_FIELD).toBe('lastSeenAt')
    expect(field.type).toBe('date')
    expect(field.label).toBe('Последний вход')
    expect(field.admin?.readOnly).toBe(true)
    expect(Object.keys(field.access ?? {})).toEqual(['update'])
  })

  it('коллекция объявляет серверные поля хелперами и в прежнем порядке', () => {
    const fields = Visitors.fields as { name?: string }[]
    expect(fields.map((f) => f.name)).toEqual([
      ESA_SUB_FIELD,
      'displayName',
      'contacts',
      VISITOR_SUBSCRIBED_FIELD,
      VISITOR_UNSUBSCRIBED_AT_FIELD,
      VISITOR_LAST_SEEN_FIELD,
    ])
  })

  // Побайтная сверка «старое vs ново»: объявления, написанные руками ДО
  // раунда, и объявления из общего модуля — один и тот же объект. Если поле
  // поменяет форму (тип, подпись, обязательность, доступ), сверка станет
  // красной — то есть «безопасное обслуживание» не станет сменой поведения.
  it('прежнее: объявления полей — побайтно как были', () => {
    expect(visitorSubscribedField()).toEqual({
      name: 'subscribed',
      type: 'checkbox',
      label: 'Подписан на новости',
      defaultValue: false,
      access: { update: payloadServerField },
    })

    expect(visitorUnsubscribedAtField()).toEqual({
      name: 'unsubscribedAt',
      type: 'date',
      label: 'Отписка',
      admin: {
        readOnly: true,
        description: 'Проставляется сервером, вручную не правится. Ретеншн — 12 месяцев с последнего входа.',
      },
      access: { update: payloadServerField },
    })

    expect(visitorLastSeenField()).toEqual({
      name: 'lastSeenAt',
      type: 'date',
      label: 'Последний вход',
      admin: { readOnly: true },
      access: { update: payloadServerField },
    })
  })

  it('СТОРОЖ: в коллекции серверное поле не объявляется руками', () => {
    // ⚠️ ПРАВИЛО — ИЗ ОБЩЕГО МЕСТА (промт КАРМАНА #1357). Копия правила
    // (`text.includes("name: 'поле'")`) знала ТОЛЬКО одну форму объявления —
    // одинарные кавычки: объявление в двойных или обратных проходило молча.
    const offenders = fieldDeclarationOffenders(
      readFileSync(join(SRC_ROOT, 'collections', 'Visitors.ts'), 'utf8'),
      [VISITOR_SUBSCRIBED_FIELD, VISITOR_UNSUBSCRIBED_AT_FIELD, VISITOR_LAST_SEEN_FIELD],
      [visitorSubscribedField, visitorUnsubscribedAtField, visitorLastSeenField],
    )
    expect(offenders).toEqual([])
  })
})

// ── Сторож: имя поля — КОНТРАКТ, и в рантайме оно руками не пишется ─────────
//
// ⚠️ ДВА ПРАВИЛА, А НЕ ОДНО, И РАЗНЫЕ ИМЕНА ДЛЯ НИХ.
//
// Имя `lastSeenAt` встречается в проекте ТОЛЬКО здесь — значит правило может
// быть строгим и общим: ни один исходник, кроме владельца, не пишет его
// руками.
//
// Имена `subscribed` и `unsubscribedAt` — ОБЫЧНЫЕ: `subscribed` есть и у
// коллекции `posts` (группа `source`), и в текстах. Запретить их по всему
// проекту — значит запретить чужой код. Поэтому для них правило УЗКОЕ: в
// файлах, которые работают с коллекцией `visitors`, эти имена руками не
// пишутся.
//
// И в том, и в другом случае сторож смотрит КОД, а не комментарий
// (`lib/testSupport.ts` → `withoutComments`): упоминание имени поля в
// комментарии — это описание правила, а не его копия.

describe('сторож: имя серверного поля записи посетителя — один источник', () => {
  it('вне fields/visitors.ts имя поля «последний вход» руками не пишется', () => {
    // Разрешено ровно три места:
    //   • `fields/visitors.ts` — сам источник имён (константы + объявления);
    //   • `payload-types.ts` — генерируются из коллекции, руками не правятся;
    //   • миграции — это схема БД (там колонки в змеином регистре), её не
    //     переписывают: прод-миграции — по слову владельца (#017).
    const allowed = new Set([
      resolve(SRC_ROOT, 'fields', 'visitors.ts'),
      resolve(SRC_ROOT, 'payload-types.ts'),
    ])
    const offenders = sourceFiles(SRC_ROOT)
      .filter((file) => !allowed.has(file))
      .filter((file) => !file.includes(`${join('src', 'migrations')}`))
      .filter((file) => writesFieldName(codeOf(file), VISITOR_LAST_SEEN_FIELD))
      .map((file) => relPath(file, SRC_ROOT))
    expect(offenders).toEqual([])
  })

  it('в файлах коллекции `subscribed` и `unsubscribedAt` руками не пишутся', () => {
    // Кто работает с коллекцией — тот и должен брать имена из владельца.
    // Множество «работающих с коллекцией» выводится из самого слага: файл,
    // который упоминает `visitors`, работает с этой коллекцией.
    // Правило — ОДНО место (`lib/testSupport.ts` → `mentionsCollection`) и
    // знает все виды кавычек (промт КАРМАНА #1334).
    const offenders = sourceFiles(SRC_ROOT)
      .filter((file) => !file.includes(`${join('src', 'migrations')}`))
      .filter((file) => file !== resolve(SRC_ROOT, 'fields', 'visitors.ts'))
      .filter((file) => file !== resolve(SRC_ROOT, 'payload-types.ts'))
      .filter((file) => mentionsCollection(codeOf(file), 'visitors'))
      .filter((file) =>
        [VISITOR_SUBSCRIBED_FIELD, VISITOR_UNSUBSCRIBED_AT_FIELD].some((name) =>
          writesFieldName(codeOf(file), name),
        ),
      )
      .map((file) => relPath(file, SRC_ROOT))
    expect(offenders).toEqual([])
  })
})
