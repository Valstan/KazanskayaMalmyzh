import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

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
// (разбор #905) и типы объектов карты (разбор #887): правило, написанное
// в нескольких копиях, разъезжается при первой же правке.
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
// Расхождение при этом МОЛЧАЛИВОЕ: до правки админки всё выглядит исправным.

const SRC_ROOT = join(process.cwd(), 'src')

const listFiles = (dir: string): string[] => {
  const found: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) found.push(...listFiles(full))
    else if (/\.(ts|tsx)$/.test(entry.name)) found.push(full)
  }
  return found
}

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
    const allowed = new Set([
      join(SRC_ROOT, 'lib', 'subscriberStatus.ts'),
      join(SRC_ROOT, 'payload-types.ts'),
    ])
    const offenders: string[] = []
    for (const file of listFiles(SRC_ROOT)) {
      if (allowed.has(file)) continue
      if (/\.test\.tsx?$/.test(file)) continue
      if (file.includes(`${join('src', 'migrations')}`)) continue
      const text = readFileSync(file, 'utf8')
      for (const literal of ["'pending'", '"pending"', "'confirmed'", '"confirmed"']) {
        if (text.includes(literal)) offenders.push(`${relative(SRC_ROOT, file)}: ${literal}`)
      }
    }
    expect(offenders).toEqual([])
  })
})
