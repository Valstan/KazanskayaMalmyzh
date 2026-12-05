import { join, resolve } from 'node:path'
import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { Subscribers } from '../collections/Subscribers'
import {
  codeOf,
  fieldDeclarationOffenders,
  mentionsCollection,
  relPath,
  sourceFiles,
  writesFieldName,
} from '../lib/testSupport'
import {
  SUBSCRIBER_STATUS_OPTIONS,
  SUBSCRIBER_STATUS_PENDING,
} from '../lib/subscriberStatus'

import {
  subscriberSourceField,
  subscriberStatusField,
  subscriberTokenHashField,
  SUBSCRIBER_SOURCE_FIELD,
  SUBSCRIBER_STATUS_FIELD,
  SUBSCRIBER_TOKEN_HASH_FIELD,
} from './subscribers'

// Серверные поля подписчика — один источник (промт КАРМАНА #1232).
//
// ⚠️ БЫЛО. Три поля подписчика (`status`, `tokenHash`, `source`) были объявлены
// руками прямо в коллекции `collections/Subscribers.ts`, а их имена жили ещё и в
// рантайме руками: запись и проверка в маршруте подписки, запись в маршруте
// подтверждения, откат токена и — главное — ОТБОР строки подписчика по хэшу
// токена (`lib/notify.ts` → `findSubscriberByToken`), то есть по этому имени
// работают ссылки из письма.
//
// ⚠️ ЧЕМ ЭТО ОПЛАЧЕНО. Имя поля — контракт, а не оформление: сервер кладёт в
// него значение, а по нему ищется строка. Расхождение МОЛЧАЛИВОЕ, и у каждого
// поля своё:
//   • `status` — поле НЕ `required` (есть значение по умолчанию), то есть
//     неизвестное свойство Payload тихо не пишет: подтверждение подписки тихо
//     не сработало бы — человек увидел бы «Готово: позовём вас на ярмарку», а
//     строка осталась бы «ждёт подтверждения»;
//   • `source` — та же тишина: место формы перестало бы записываться;
//   • `tokenHash` — здесь разъезд громкий (поле `required`), но по этому же
//     имени строка ИЩЕТСЯ, а отбор по неизвестному полю Payload отвергает
//     проверкой пути запроса.
//
// Здесь проверяем и поведение (объявления прежние, побайтно), и сторожа: имя
// поля руками не пишется.

const SRC_ROOT = join(process.cwd(), 'src')

// ⚠️ ПРАВИЛО ЧТЕНИЯ — ИЗ ОБЩЕГО МЕСТА (промт КАРМАНА #1292). Раньше здесь были
// свои копии `codeOf` и `rel` — копии одного и того же правила, что и в
// `lib/testSupport.ts` (см. там про дыру с `//` внутри строкового литерала).

/**
 * HTTP-статус ответа — ДРУГОЙ контракт, а не поле коллекции.
 *
 * `NextResponse.json(тело, { status: 400 })` — это опция HTTP-ответа Next.js.
 * Имя у неё совпадает с именем поля «Статус» у подписчика, но контракты разные:
 * значение у HTTP-опции — ЧИСЛО, а у поля коллекции — строка из закрытого
 * набора (`pending` / `confirmed`). Поэтому перед проверкой убираем ровно эту
 * форму (`status: <число>`), а всё остальное — «настоящее» имя поля — ловим.
 *
 * Ложно-зелёной эта исключение не делает: у поля «Статус» значение всегда
 * строка (`SUBSCRIBER_STATUS_*`), то есть числовой статус в теле записи
 * появиться не может.
 */
const HTTP_STATUS_OPTION = /(\{|,)\s*status\s*:\s*\d+/g

/** Код без HTTP-опции ответа. */
const withoutHttpStatus = (code: string): string =>
  code.replace(HTTP_STATUS_OPTION, '$1 httpStatus:')

describe('серверные поля подписчика', () => {
  it('прежнее: статус — имя, тип, подпись, значение по умолчанию, опции, админка', () => {
    const field = subscriberStatusField({
      defaultValue: SUBSCRIBER_STATUS_PENDING,
      options: SUBSCRIBER_STATUS_OPTIONS,
    }) as unknown as {
      name: string
      type: string
      label: string
      defaultValue?: string
      options?: { label: string; value: string }[]
      admin?: { readOnly?: boolean; description?: string }
    }
    expect(field.name).toBe(SUBSCRIBER_STATUS_FIELD)
    expect(SUBSCRIBER_STATUS_FIELD).toBe('status')
    expect(field.type).toBe('select')
    expect(field.label).toBe('Статус')
    expect(field.defaultValue).toBe(SUBSCRIBER_STATUS_PENDING)
    expect(field.options).toEqual(SUBSCRIBER_STATUS_OPTIONS)
    expect(field.admin?.readOnly).toBe(true)
    expect(field.admin?.description).toBe('Меняется только ссылками из писем.')
  })

  it('прежнее: хэш токена — имя, тип, подпись, обязательность, админка', () => {
    const field = subscriberTokenHashField() as unknown as {
      name: string
      type: string
      label: string
      required?: boolean
      admin?: { readOnly?: boolean; description?: string }
    }
    expect(field.name).toBe(SUBSCRIBER_TOKEN_HASH_FIELD)
    expect(SUBSCRIBER_TOKEN_HASH_FIELD).toBe('tokenHash')
    expect(field.type).toBe('text')
    expect(field.label).toBe('Хэш токена')
    expect(field.required).toBe(true)
    expect(field.admin?.readOnly).toBe(true)
    expect(field.admin?.description).toBe(
      'SHA-256 токена из письма. Сам токен нигде не хранится.',
    )
  })

  it('прежнее: откуда пришли — имя, тип, подпись, админка', () => {
    const field = subscriberSourceField() as unknown as {
      name: string
      type: string
      label: string
      admin?: { readOnly?: boolean; description?: string }
    }
    expect(field.name).toBe(SUBSCRIBER_SOURCE_FIELD)
    expect(SUBSCRIBER_SOURCE_FIELD).toBe('source')
    expect(field.type).toBe('text')
    expect(field.label).toBe('Откуда пришли')
    expect(field.admin?.readOnly).toBe(true)
    expect(field.admin?.description).toBe('Место формы, например home-photoband.')
  })

  it('коллекция объявляет серверные поля хелперами и в прежнем порядке', () => {
    const fields = Subscribers.fields as { name?: string }[]
    expect(fields.map((f) => f.name)).toEqual([
      'email',
      SUBSCRIBER_STATUS_FIELD,
      SUBSCRIBER_TOKEN_HASH_FIELD,
      SUBSCRIBER_SOURCE_FIELD,
    ])
  })

  // Побайтная сверка «старое vs ново»: объявления, написанные руками ДО
  // раунда, и объявления из общего модуля — один и тот же объект. Если поле
  // поменяет форму (тип, подпись, обязательность, доступ), сверка станет
  // красной — то есть «безопасное обслуживание» не станет сменой поведения.
  it('прежнее: объявления полей — побайтно как были', () => {
    expect(
      subscriberStatusField({
        defaultValue: SUBSCRIBER_STATUS_PENDING,
        options: SUBSCRIBER_STATUS_OPTIONS,
      }),
    ).toEqual({
      name: 'status',
      type: 'select',
      label: 'Статус',
      defaultValue: 'pending',
      options: SUBSCRIBER_STATUS_OPTIONS,
      admin: { readOnly: true, description: 'Меняется только ссылками из писем.' },
    })

    expect(subscriberTokenHashField()).toEqual({
      name: 'tokenHash',
      type: 'text',
      label: 'Хэш токена',
      required: true,
      admin: {
        readOnly: true,
        description: 'SHA-256 токена из письма. Сам токен нигде не хранится.',
      },
    })

    expect(subscriberSourceField()).toEqual({
      name: 'source',
      type: 'text',
      label: 'Откуда пришли',
      admin: { readOnly: true, description: 'Место формы, например home-photoband.' },
    })
  })

  it('СТОРОЖ: в коллекции серверное поле не объявляется руками', () => {
    // ⚠️ ПРАВИЛО — ИЗ ОБЩЕГО МЕСТА (промт КАРМАНА #1357). Копия правила
    // (`text.includes("name: 'поле'")`) знала ТОЛЬКО одну форму объявления —
    // одинарные кавычки: объявление в двойных или обратных проходило молча.
    const offenders = fieldDeclarationOffenders(
      readFileSync(join(SRC_ROOT, 'collections', 'Subscribers.ts'), 'utf8'),
      [SUBSCRIBER_STATUS_FIELD, SUBSCRIBER_TOKEN_HASH_FIELD, SUBSCRIBER_SOURCE_FIELD],
      [subscriberStatusField, subscriberTokenHashField, subscriberSourceField],
    )
    expect(offenders).toEqual([])
  })
})

// ── Сторож: имя поля — КОНТРАКТ, и в рантайме оно руками не пишется ─────────
//
// ⚠️ ДВА ПРАВИЛА, А НЕ ОДНО, И РАЗНЫЕ ИМЕНА ДЛЯ НИХ.
//
// Имя `tokenHash` встречается в проекте ТОЛЬКО здесь — значит правило может быть
// строгим и общим: ни один исходник, кроме владельца, не пишет его руками.
//
// Имена `status` и `source` — ОБЫЧНЫЕ: `status` есть у любой записи Payload
// (`_status`), `source` — группа в коллекции `posts`. Запретить их по всему
// проекту — значит запретить чужой код. Поэтому для них правило УЗКОЕ: в
// файлах, которые работают с коллекцией `subscribers`, эти имена руками не
// пишутся.
//
// И в том, и в другом случае сторож смотрит КОД, а не комментарий
// (`lib/testSupport.ts` → `withoutComments`): упоминание имени поля в
// комментарии — это описание правила, а не его копия.

describe('сторож: имя серверного поля подписчика — один источник', () => {
  it('вне fields/subscribers.ts имя поля «хэш токена» руками не пишется', () => {
    // Разрешено ровно три места:
    //   • `fields/subscribers.ts` — сам источник имён (константы + объявления);
    //   • `payload-types.ts` — генерируются из коллекции, руками не правятся;
    //   • миграции — это схема БД (там колонки в змеином регистре), её не
    //     переписывают: прод-миграции — по слову владельца (#017).
    const allowed = new Set([
      resolve(SRC_ROOT, 'fields', 'subscribers.ts'),
      resolve(SRC_ROOT, 'payload-types.ts'),
    ])
    const offenders = sourceFiles(SRC_ROOT)
      .filter((file) => !allowed.has(file))
      .filter((file) => !file.includes(`${join('src', 'migrations')}`))
      .filter((file) => writesFieldName(codeOf(file), SUBSCRIBER_TOKEN_HASH_FIELD))
      .map((file) => relPath(file, SRC_ROOT))
    expect(offenders).toEqual([])
  })

  it('в файлах коллекции `status` и `source` руками не пишутся', () => {
    // Кто работает с коллекцией — тот и должен брать имена из владельца.
    // Множество «работающих с коллекцией» выводится из самого слага: файл,
    // который упоминает `subscribers`, работает с этой коллекцией.
    // Правило — ОДНО место (`lib/testSupport.ts` → `mentionsCollection`) и
    // знает все виды кавычек (промт КАРМАНА #1334).
    const offenders = sourceFiles(SRC_ROOT)
      .filter((file) => !file.includes(`${join('src', 'migrations')}`))
      .filter((file) => file !== resolve(SRC_ROOT, 'fields', 'subscribers.ts'))
      .filter((file) => file !== resolve(SRC_ROOT, 'payload-types.ts'))
      .filter((file) => mentionsCollection(codeOf(file), 'subscribers'))
      .filter((file) =>
        [SUBSCRIBER_STATUS_FIELD, SUBSCRIBER_SOURCE_FIELD].some((name) =>
          writesFieldName(withoutHttpStatus(codeOf(file)), name),
        ),
      )
      .map((file) => relPath(file, SRC_ROOT))
    expect(offenders).toEqual([])
  })
})
