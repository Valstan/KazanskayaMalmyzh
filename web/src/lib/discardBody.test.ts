// Освобождение HTTP-соединения в ветке отказа — ОДИН владелец, и сторож на него.
//
// ⚠️ ЗАЧЕМ (промт КАРМАНА #1479, замер 07.12). Правило «тело ответа в ветке
// отказа дочитывается и выбрасывается» жило **приватно** в `lib/ingestImage.ts`,
// — а клиент комнаты КАРМАНА (`lib/auth/vault.ts`) делал то же самое, только
// **НЕПРАВИЛЬНО**: возвращался с отказом, не тронув тело.
//
// ⚠️ ЧЕМ ЭТО ОПЛАЧЕНО. HTTP не отдаёт сокет обратно в пул keep-alive, пока тело
// ответа не прочитано, — то есть каждый отказ оставлял соединение **занятым**.
// Замерено на локальном сервере (счётчик TCP-соединений): 20 запросов с телом
// 200 КБ давали **20** соединений вместо единиц, а ветка «не-ok» — **30** (10
// заходов × 3 попытки). То же, что чинили в `lib/ingestImage.ts` для #538/#832,
// — но там правило было приватным, и второй потребитель его не увидел.
//
// ⚠️ СТОРОЖ ПРОВЕРЯЕТ ФАКТ, А НЕ ОДНО НАПИСАНИЕ (линза §3, стыки 28, 31, 34, 35):
//   • правило объявлено ровно в одном месте: потолок тела (`DISCARD_BODY_LIMIT`)
//     и сам помощник живут во владельце, а не в копии по файлам;
//   • потребители берут правило у владельца ПО ФАКТУ: файл, который зовёт
//     `discardBody(`, импортирует модуль-владелец;
//   • правило не переэкспортируется из другого модуля — второй путь импорта;
//   • и поведение самого правила: тело прочитано, потолок соблюдён, оборванный
//     поток не роняет вызывающего.
//
// ⚠️ ГРАНИЦА НАЗВАНА ЧЕСТНО. «Долив» в `lib/ingestImage.ts` → `readBodyWithLimit`
// — **не** копия этого правила: там нужен **размер** тела (он попадает в текст
// отказа «too large: more than <потолок> bytes»), и общий помощьник, который
// тело просто выбрасывает, эту задачу не решает. Это ДРУГОЕ правило — «прочитать
// с потолком», — и его владелец другой.
import { dirname, resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { DISCARD_BODY_LIMIT, discardBody } from './discardBody'
import { codeOnlyOf, importsModule, reexportsRule, ruleOffenders } from './testSupport'

const SRC_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** Владелец правила — ему можно писать факты руками. */
const OWNER = resolve(SRC_ROOT, 'lib/discardBody.ts')

/**
 * Этот сторож — исключение из правила, и исключение НАЗВАНО: он держит сам
 * признак копии (чтобы искать его), и потому сам подошёл бы под правило.
 */
const GUARD = resolve(SRC_ROOT, 'lib/discardBody.test.ts')

/**
 * Признак «здесь своё объявление правила» — экспорт потолка тела.
 *
 * ⚠️ СОБРАН ИЗ ДВУХ КУСКОВ, а не написан строкой: иначе сторож поймал бы сам
 * себя (в файле сторожа лежит сам признак — и проверка «правило не
 * переэкспортируется» увидела бы в нём объявление). Тот же приём, что и в
 * проекте с правилами из нескольких кусков (ADR-0013 §1).
 */
const RULE_DECLARATION = ['export const', 'DISCARD_BODY_LIMIT'].join(' ')

/**
 * Клиентский компонент — признак по директиве `'use client'` в первой строке.
 *
 * ⚠️ ФАКТ, А НЕ СПИСОК ФАЙЛОВ: директива стоит в файле, и её читает сам
 * файл. Рукописный список клиентских компонентов разошёлся бы с кодом при
 * первом же новом компоненте — а сломался бы тихо (сторож начал бы ругаться
 * на файл, который сети не касается).
 */
const isClientComponent = (file: string): boolean => {
  const first = readFileSync(file, 'utf8').split('\n').find((line) => line.trim().length > 0)
  return (first ?? '').trim() === "'use client'"
}

describe('освобождение соединения — один владелец', () => {
  it('правило объявлено ровно в одном файле — у владельца', () => {
    // ⚠️ ПО КОДУ, а не по упоминанию в тексте: объявление — это код, а описание
    // правила в комментарии — нет. Обход — общий (линза §3, стык 34).
    const offenders = ruleOffenders(SRC_ROOT, (code) => code.includes(RULE_DECLARATION), {
      allowed: [OWNER, GUARD],
      includeTests: true,
    })
    expect(offenders).toEqual([])
  })

  it('тот, кто зовёт правило, берёт его у владельца', () => {
    // ⚠️ УЧАСТНИКИ — ПО ФАКТУ: файл, который ВЫЗЫВАЕТ `discardBody(`, обязан
    // импортировать модуль-владелец. Иначе появился бы второй путь импорта —
    // и правка одного места оставила бы другие старыми (линза §3, стык 35).
    const offenders = ruleOffenders(
      SRC_ROOT,
      (code) => code.includes('discardBody(') && !importsModule(code, 'discardBody'),
      { allowed: [OWNER], includeTests: true },
    )
    expect(offenders).toEqual([])
  })

  it('правило не переэкспортируется из другого модуля', () => {
    const offenders = ruleOffenders(
      SRC_ROOT,
      (code) => reexportsRule(code, { names: ['discardBody', 'DISCARD_BODY_LIMIT'], module: 'discardBody' }),
      { allowed: [OWNER], includeTests: true },
    )
    expect(offenders).toEqual([])
  })

  // ⚠️ ПОТРЕБИТЕЛЬ, КОТОРЫЙ МИМО ПРАВИЛА (промт КАРМАНА #1459, замер 09.12).
  //
  // Три проверки выше смотрят на ВЛАДЕЛЬЦА правила (где оно объявлено, откуда
  // его берут, не переэкспортируется ли оно). А эта — на ПОТРЕБИТЕЛЕЙ: файл,
  // который ходит в сеть, обязан знать общее правило освобождения.
  //
  // ⚠️ ЧЕМ ЭТО ОПЛАЧЕНО. Правило было, а потребитель мимо него прошёл: клиент
  // ЕСА (`lib/auth/oidc.ts`) в обеих своих ветках отказа бросал исключение с
  // непрочитанным телом. Замер (локальный сервер, 20 запросов с телом 200 КБ):
  // 20 соединений вместо 2-3 у пула keep-alive. То есть класс дефекта — не
  // «правило написано дважды», а «правило есть, а один из потребителей о нём
  // не знает»: такой дефект виден только обходом всего проекта.
  //
  // Ловим и ВЫЗОВ (`fetch(...)`), и ПОДСТАНОВКУ (`opts.fetchImpl ?? fetch`) —
  // второй вид у нас в `lib/auth/vault.ts` и `lib/ingestImage.ts`, и по одному
  // только вызову второй потребитель правила проскочил бы мимо. Имя — по
  // границе слова: `fetchImpl` — другое имя, а не наше.
  it('каждый файл, который ходит в сеть, знает правило', () => {
    const performsHttpRequest = /(?<![\w$])fetch(?![\w$])/
    const knowsReleaseRule = /(?<![\w$])discardBody(?![\w$])/
    const offenders = ruleOffenders(
      SRC_ROOT,
      (code) => performsHttpRequest.test(code) && !knowsReleaseRule.test(code),
      {
        read: codeOnlyOf,
        // Клиентский компонент — исключение, и исключение НАЗВАНО: его `fetch`
        // — браузерный (запрос к НАШЕМУ же API из браузера), и соединение
        // принадлежит браузеру, а не серверу. Общее правило — для серверных
        // HTTP-клиентов, которые сами держат сокет.
        skip: isClientComponent,
      },
    )
    expect(offenders).toEqual([])
  })
})

describe('поведение правила', () => {
  it('тело ответа прочитано — соединение можно вернуть в пул', async () => {
    const response = new Response('x'.repeat(1000))
    expect(response.bodyUsed).toBe(false)
    await discardBody(response)
    expect(response.bodyUsed).toBe(true)
  })

  it('тело без потока (204) — не падает', async () => {
    const response = new Response(null, { status: 204 })
    await expect(discardBody(response)).resolves.toBeUndefined()
  })

  it('оборванный поток не роняет вызывающего', async () => {
    // Сервер оборвал соединение посреди тела — освобождать нечего, но и падать
    // нельзя: ветка отказа и так возвращает отказ, а не исключение.
    const response = new Response(
      new ReadableStream({
        start(controller) {
          controller.error(new Error('поток оборван'))
        },
      }),
    )
    await expect(discardBody(response)).resolves.toBeUndefined()
  })

  it('тело больше потолка — дочитывание прекращается, но без падения', async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(DISCARD_BODY_LIMIT + 1024))
        controller.close()
      },
    })
    const response = new Response(body)
    await expect(discardBody(response)).resolves.toBeUndefined()
  })
})
