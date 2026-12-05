import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import { ruleOffenders, writesValue } from './testSupport'

import {
  SUBSCRIBER_STATUS_CONFIRMED,
  SUBSCRIBER_STATUS_OPTIONS,
  SUBSCRIBER_STATUS_PENDING,
} from './subscriberStatus'

// Статус подписчика — ОДИН источник (промт КАРМАНА #1129).
//
// ⚠️ ЧТО БЫЛО. Значения статуса ('pending' / 'confirmed') были написаны руками
// в четырёх местах: в селекте админки (`collections/Subscribers.ts`), в
// `defaultValue` того же поля, в маршруте подписки и в маршруте подтверждения.
// Это ровно та болезнь, что уже чинили в проекте дважды — рубрики новостей
// (разбор #905) и типы объектов карты (разбор #887): правило, написанное в
// нескольких копиях, разъезжается при первой же правке.
//
// ⚠️ ЧЕМ ЭТО ОПЛАЧЕНО. Значение статуса — это контракт между полем-селектом в
// админке и кодом, который его пишет. Payload проверяет значение поля по
// списку опций (`fields/validations.js` → `select`: значение не из опций →
// `validation:invalidSelection` → ValidationError). То есть если владелец
// переименует опцию в админке, то:
//   • маршрут подписки отвечает 400 «invalid-email» — человеку с вполне
//     годным адресом говорит, что адрес негодный;
//   • маршрут подтверждения отвечает 500 — ссылка из письма не работает.
//
// Разъезд при этом МОЛЧАЛИВЫЙ: до правки админки всё выглядит исправным.
//
// ⚠️ ПРАВИЛО ЧТЕНИЯ — ИЗ ОБЩЕГО МЕСТА (промт КАРМАНА #1292). Раньше здесь была
// своя копия обхода проекта (`listFiles`) — вторая реализация того же, что
// `lib/testSupport.ts` → `sourceFiles`, и копии уже разошлись: эта брала и
// файлы тестов, а та — нет. Теперь обход один, и сторож читает КОД, а не
// комментарии (линза §3, стык 28).

const SRC_ROOT = join(process.cwd(), 'src')

describe('статус подписчика — один источник', () => {
  it('значения прежние', () => {
    expect(SUBSCRIBER_STATUS_PENDING).toBe('pending')
    expect(SUBSCRIBER_STATUS_CONFIRMED).toBe('confirmed')
  })

  it('опции селекта прежние (значение и подпись)', () => {
    expect(SUBSCRIBER_STATUS_OPTIONS).toEqual([
      { label: 'Ждёт подтверждения', value: 'pending' },
      { label: 'Подтверждена', value: 'confirmed' },
    ])
  })

  it('СТОРОЖ: статус не написан руками вне модуля', () => {
    // Файлы, где литерал статуса — законная часть контракта, а не копия
    // правила:
    //   • сам модуль-источник;
    //   • типы Payload (`payload-types.ts`) — генерируются из коллекции;
    //   • миграции — это схема БД, её не переписывают (прод-миграции — по
    //     слову владельца, #017);
    //   • тесты.
    const offenders = ruleOffenders(
      SRC_ROOT,
      (code) => writesValue(code, 'pending') || writesValue(code, 'confirmed'),
      {
        allowed: [
          resolve(SRC_ROOT, 'lib', 'subscriberStatus.ts'),
          resolve(SRC_ROOT, 'payload-types.ts'),
        ],
        skip: (file) => file.includes(`${join('src', 'migrations')}`),
      },
    )
    expect(offenders).toEqual([])
  })

  // Таблица примеров (линза §3, стык 28): правило проверки само проверяется —
  // иначе дыра в нём живёт тихо.
  it.each([
    ["status: 'pending'", true],
    ['status: "pending"', true],
    ["status: 'confirmed'", true],
    ["status: 'draft'", false],
    ["status: 'pendingish'", false],
    ['// status: "pending"', false],
  ])('написание %s → нарушение: %s', (snippet, expected) => {
    const detected = writesValue(snippet, 'pending') || writesValue(snippet, 'confirmed')
    expect(detected).toBe(expected)
  })
})
