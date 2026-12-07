// Ловушка для ботов — один источник, и сторож на неё.
//
// ⚠️ ЗАЧЕМ (промт КАРМАНА #1454, замер 07.12). Имя поля ловушки было написано
// руками в ДВУХ местах — в форме (`name="company"`, ключ `company` в теле
// запроса) и на сервере (`lib/notify.ts` → `HONEYPOT_FIELD`). Разъезд был
// МОЛЧАЛИВЫМ: переименование поля в одном месте не ломает ни сборку, ни
// тесты — ловушка просто перестаёт ловить, и подписки от ботов идут в базу как
// обычные.
//
// ⚠️ СТОРОЖ ПРОВЕРЯЕТ ФАКТ, А НЕ ОДНО НАПИСАНИЕ (линза §3, стыки 28, 31, 34, 35):
//
//   • литерал имени поля ловушки в проекте встречается ровно в одном файле —
//     во владельце; обход ВСЕГО проекта общим правилом (`lib/testSupport.ts` →
//     `ruleOffenders`), а не по рукописному списку файлов;
//   • участники берут владельца ПО ФАКТУ: файл, который работает с маршрутом
//     подписки по HTTP, импортирует модуль-владелец ловушки;
//   • условие срабатывания вызывается ровно в одном файле — в маршруте
//     подписки, — то есть копии правила нет;
//   • правило не переэкспортируется из другого модуля — второй путь импорта
//     (стык 35 линзы).
//
// ⚠️ ГРАНИЦА НАЗВАНА ЧЕСТНО. Правило «литерал имени поля ловушки» строго по
// всему проекту: слово `company` — обычное английское слово, и если в проекте
// появится честный английский текст с этим словом, правило придётся уточнить
// (сузить до участников подписки). Сейчас в проекте такого текста нет.
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { HONEYPOT_FIELD, isHoneypotFilled } from './notifyHoneypot'
import {
  callersOf,
  importsModule,
  reexportsRule,
  ruleOffenders,
  writesValue,
} from './testSupport'

const SRC_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OWNER = resolve(SRC_ROOT, 'lib/notifyHoneypot.ts')
/** Имя модуля-владельца — для проверки «один путь импорта». */
const OWNER_MODULE = 'notifyHoneypot'

describe('ловушка для ботов: имя поля — один источник', () => {
  it('имя поля ловушки руками не пишется вне владельца', () => {
    // ⚠️ ПО СОДЕРЖИМОМУ ЛИТЕРАЛА, а не по подстроке: копия имени, написанная
    // иначе (в двойных или обратных кавычках), прошла бы сторож молча
    // (линза §3, стык 28).
    const offenders = ruleOffenders(SRC_ROOT, (code) => writesValue(code, HONEYPOT_FIELD), {
      allowed: [OWNER],
    })
    expect(offenders).toEqual([])
  })

  it('правило ловушки не переэкспортируется из другого модуля', () => {
    // Второй путь импорта: потребитель взял бы константу из другого модуля, и
    // правило снова разъехалось бы при первой же правке — молча.
    const offenders = ruleOffenders(
      SRC_ROOT,
      (code) =>
        reexportsRule(code, {
          names: ['HONEYPOT_FIELD', 'isHoneypotFilled'],
          module: OWNER_MODULE,
        }),
      { allowed: [OWNER] },
    )
    expect(offenders).toEqual([])
  })

  it('тот, кто работает с маршрутом подписки по HTTP, берёт ловушку из владельца', () => {
    // ⚠️ УЧАСТНИКИ — ПО ФАКТУ, А НЕ СПИСКОМ РУКАМИ: файл, который импортирует
    // владельца адресов (`lib/apiRoutes.ts`) и упоминает ключ маршрута подписки.
    // Список файлов руками — это стык 34 линзы: сторож по списку проверяет
    // ровно то место, где копий и не было.
    const offenders = ruleOffenders(
      SRC_ROOT,
      (code) =>
        importsModule(code, 'apiRoutes') &&
        code.includes('notifySubscribe') &&
        !importsModule(code, OWNER_MODULE),
    )
    expect(offenders).toEqual([])
  })

  it('условие срабатывания ловушки вызывается ровно в маршруте подписки', () => {
    // Копии условия быть не должно: срабатывание ловушки — одно место.
    const callers = callersOf(SRC_ROOT, 'isHoneypotFilled')
    expect(callers).toEqual(['app/api/notify/subscribe/route.ts'])
  })
})

describe('условие срабатывания ловушки', () => {
  it('человек: поле не заполнено — ловушка молчит', () => {
    expect(isHoneypotFilled('')).toBe(false)
    expect(isHoneypotFilled(undefined)).toBe(false)
    expect(isHoneypotFilled(null)).toBe(false)
  })

  it('бот: поле заполнено строкой — ловушка срабатывает', () => {
    expect(isHoneypotFilled('спам')).toBe(true)
    expect(isHoneypotFilled(' ')).toBe(true)
  })

  it('бот с НЕ-СТРОКОЙ больше не проходит ловушку насквозь', () => {
    // ⚠️ БЫЛО: `typeof value === 'string' && value !== ''` — ловушка ловила
    // только строку, и бот с числом или объектом проходил насквозь: строка
    // подписчика создавалась, письмо уходило.
    expect(isHoneypotFilled(123)).toBe(true)
    expect(isHoneypotFilled(true)).toBe(true)
    expect(isHoneypotFilled({ bot: true })).toBe(true)
    expect(isHoneypotFilled(['спам'])).toBe(true)
  })
})

describe('контракт ловушки: побайтно как было', () => {
  it('имя поля ловушки — та же строка, что была', () => {
    // Побайтная сверка «старое vs ново»: имя поля — это контракт с формой
    // (`name` в разметке, ключ в теле запроса) и с маршрутом, который это
    // тело читает. Смена строки — смена контракта, а не рефакторинг.
    expect(HONEYPOT_FIELD).toBe('company')
  })
})
