import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { ruleOffenders, writesValue } from './testSupport'
import {
  SUBSCRIBE_ERROR_CODES,
  SUBSCRIBE_ERROR_INVALID_EMAIL,
  SUBSCRIBE_ERROR_INVALID_JSON,
  SUBSCRIBE_ERROR_MAIL_FAILED,
  SUBSCRIBE_ERROR_TOO_MANY,
  SUBSCRIBE_MESSAGE_FALLBACK,
  SUBSCRIBE_MESSAGE_INVALID_EMAIL,
  SUBSCRIBE_MESSAGE_TOO_MANY,
  subscribeErrorMessage,
} from './notifyErrors'

// Контракт ответа подписки — один источник на сервер и браузер.
//
// ⚠️ ЧТО ЗДЕСЯ ЛОВИМ (промт КАРМАНА #1432, замер 07.12). Коды ошибок подписки
// были написаны руками в ДВУХ файлах — в маршруте
// (`app/api/notify/subscribe/route.ts`) и в форме
// (`app/(frontend)/_components/NotifyForm.tsx`), — и разъезд между ними был
// МОЛЧАЛИВЫМ: переименование кода на сервере не ломало ни сборку, ни тесты, а
// форма молча уходила в запасной текст.
//
// Замерено (что было бы при переименовании кода на сервере):
//
//   'invalid-email' → «Похоже, в адресе опечатка — проверьте и попробуйте снова.»
//   'bad-email'     → «Письмо не ушло — попробуйте позже.»   ← неверно: письмо
//                     и не отправлялось (адрес отвергли ДО отправки), то есть
//                     человек уйдёт, так и не поправив адрес.
//
// Ни ошибки, ни записи в журнал: ровно тот класс «ошибка, которую глотают
// молча» (линза §3).

const SRC_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** Владелец контракта — единственное место, где коды написаны руками. */
const OWNER = resolve(SRC_ROOT, 'lib/notifyErrors.ts')

describe('контракт ответа подписки', () => {
  // Значения зафиксированы: это внешний контракт между сервером и браузером,
  // и его смена — не «на вкус», а отдельное решение (побайтно прежние значения).
  it('коды — те же, что были (значение зафиксировано)', () => {
    expect(SUBSCRIBE_ERROR_INVALID_JSON).toBe('invalid-json')
    expect(SUBSCRIBE_ERROR_INVALID_EMAIL).toBe('invalid-email')
    expect(SUBSCRIBE_ERROR_TOO_MANY).toBe('too-many')
    expect(SUBSCRIBE_ERROR_MAIL_FAILED).toBe('mail-failed')
    expect(SUBSCRIBE_ERROR_CODES).toEqual([
      'invalid-json',
      'invalid-email',
      'too-many',
      'mail-failed',
    ])
  })

  // Побайтная сверка: человек видит те же тексты, что и до починки.
  it('тексты — те же, что были (значение зафиксировано)', () => {
    expect(SUBSCRIBE_MESSAGE_INVALID_EMAIL).toBe('Похоже, в адресе опечатка — проверьте и попробуйте снова.')
    expect(SUBSCRIBE_MESSAGE_TOO_MANY).toBe('Слишком много попыток — попробуйте через час.')
    expect(SUBSCRIBE_MESSAGE_FALLBACK).toBe('Письмо не ушло — попробуйте позже.')
  })

  // Правило показа — прежнее, побайтно: `invalid-email` — про опечатку,
  // `too-many` — про лимит, всё остальное — про «письмо не ушло».
  it.each([
    ['invalid-email', SUBSCRIBE_MESSAGE_INVALID_EMAIL],
    ['too-many', SUBSCRIBE_MESSAGE_TOO_MANY],
    ['mail-failed', SUBSCRIBE_MESSAGE_FALLBACK],
    ['invalid-json', SUBSCRIBE_MESSAGE_FALLBACK],
    ['что-то незнакомое', SUBSCRIBE_MESSAGE_FALLBACK],
    ['', SUBSCRIBE_MESSAGE_FALLBACK],
  ])('код %s → %s', (code, expected) => {
    expect(subscribeErrorMessage(code)).toBe(expected)
  })

  it('кода нет — тоже запасной текст (ответ без тела)', () => {
    expect(subscribeErrorMessage(null)).toBe(SUBSCRIBE_MESSAGE_FALLBACK)
    expect(subscribeErrorMessage(undefined)).toBe(SUBSCRIBE_MESSAGE_FALLBACK)
  })
})

// ── Сторож: контракт не пишется руками вне владельца ─────────────────────────
//
// ⚠️ ЧТО ЭТО ЗАКРЫВАЕТ. Правило «код ошибки пишется руками» проверялось нигде:
// ни сервер, ни форма не были под сторожем, а копий правила было две —
// серверная и клиентская. Теперь коды живут в одном месте, а сторож не даёт
// им вернуться в копии.
//
// Обход — весь `src/` (общее правило `lib/testSupport.ts` → `ruleOffenders`),
// разрешён ровно один файл: владелец контракта.
describe('сторож: контракт ответа подписки — один источник', () => {
  it('код ошибки не написан руками вне lib/notifyErrors.ts', () => {
    const offenders = ruleOffenders(
      SRC_ROOT,
      (code) => SUBSCRIBE_ERROR_CODES.some((value) => writesValue(code, value)),
      { allowed: [OWNER] },
    )
    expect(offenders).toEqual([])
  })

  // ⚠️ ТАБЛИЦА ПРИМЕРОВ (линза §3, стык 28): правило проверки само
  // проверяется. Смысл правила — «код КОНТРАКТА», то есть строковый литерал
  // с СОДЕРЖИМЫМ кода; описание поля или упоминание кода в комментарии копией
  // контракта не считаются (комментарии снимаются правилом чтения).
  it.each([
    ["{ error: 'invalid-email' }", true],
    ['{ error: "too-many" }', true],
    ["{ error: 'mail-failed' }", true],
    ["{ error: 'invalid-json' }", true],
    // Описание поля, а не значение контракта.
    ["{ error: 'описание поля' }", false],
    // Код в другом слове — не код.
    ["{ error: 'invalid-email-2' }", false],
  ])('фрагмент %s → код написан руками: %s', (fragment, expected) => {
    const written = SUBSCRIBE_ERROR_CODES.some((value) => writesValue(fragment, value))
    expect(written).toBe(expected)
  })
})
