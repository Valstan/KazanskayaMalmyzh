// Приёмка списка «позвать на дату»: валидация, honeypot-форма,
// троттлинг, токены, текст письма. Красный прогон обязателен для каждого
// правила, которое стоит между ботом и базой.
import { describe, expect, it, vi } from 'vitest'

import {
  buildConfirmEmail,
  clientIp,
  confirmUrl,
  emailFieldRule,
  findSubscriberByEmail,
  findSubscriberByToken,
  hashToken,
  isTokenFormat,
  mintToken,
  normalizeEmail,
  notifyPage,
  restoreSubscriberToken,
  rollbackSubscriberAfterMailFailure,
  subscriberRollback,
  takeThrottleSlot,
  throttleGuard,
  unsubscribeUrl,
  WINDOW_MS,
  THROTTLE_MAX_KEYS,
  type SubscriberFinder,
  type SubscriberRollbackStore,
  type SubscriberUpdater,
} from './notify'

describe('normalizeEmail', () => {
  it('принимает обычный адрес, режет пробелы и регистр', () => {
    expect(normalizeEmail('  Ivan@Primer.RU ')).toBe('ivan@primer.ru')
  })

  it('отклоняет мусор', () => {
    expect(normalizeEmail('')).toBeNull()
    expect(normalizeEmail(null)).toBeNull()
    expect(normalizeEmail(42)).toBeNull()
    expect(normalizeEmail('без-собаки')).toBeNull()
    expect(normalizeEmail('a@b')).toBeNull()
    expect(normalizeEmail('две@@собаки.ru')).toBeNull()
    expect(normalizeEmail('пробел @внутри.ru')).toBeNull()
    expect(normalizeEmail('x'.repeat(300))).toBeNull()
  })

  it('принимает IDN-адрес', () => {
    expect(normalizeEmail('иван@вмалмыже.рф')).toBe('иван@вмалмыже.рф')
  })
})

// Правило адреса — одно на форму и на коллекцию `subscribers`. Пока правила
// были разными (форма — мягко, Payload — только ASCII-домен), адрес вроде
// `иван@вмалмыже.рф` проходил форму, а запись падала ValidationError'ом —
// то есть 500 без объяснения (замерено 01.12 на Payload 3.90.1).
describe('правило поля адреса', () => {
  it('принимает всё, что принимает форма — иначе запись упадёт', () => {
    const samples = [
      'ivan@primer.ru',
      'иван@вмалмыже.рф',
      'Ivan@Primer.RU ',
      'user.name+alias@example.co.uk',
      'a_b-c@b.co',
    ]
    for (const sample of samples) {
      expect(normalizeEmail(sample)).not.toBeNull()
      expect(emailFieldRule(sample)).toBe(true)
    }
  })

  it('мусор отвергает — и говорит почему, а не молча', () => {
    expect(emailFieldRule('')).toBe('Почта обязательна')
    expect(emailFieldRule('   ')).toBe('Почта обязательна')
    expect(emailFieldRule(null)).toBe('Почта обязательна')
    expect(emailFieldRule('без-собаки')).toBe('Почта не проходит проверку')
    expect(emailFieldRule('a@b')).toBe('Почта не проходит проверку')
    expect(emailFieldRule('x'.repeat(300))).toBe('Почта не проходит проверку')
  })

  it('встроенное правило Payload наш кириллический адрес не взяло бы — это и был корень 500', async () => {
    const { validations } = await import('payload')
    const idn = 'иван@вмалмыже.рф'
    // Наше правило адрес берёт…
    expect(emailFieldRule(idn)).toBe(true)
    // …а встроенное `validations.email` (то, что Payload навешивал на поле
    // `type: 'email'`) — нет: домен у него только ASCII. `as never` — потому
    // что штатный вызов требует полного контекста запроса Payload'а.
    const payloadRule = (value: string): unknown =>
      validations.email(value, {
        required: true,
        siblingData: {},
        req: { payload: { collections: {}, config: { collections: [] } }, t: (k: string) => k },
      } as never)
    expect(payloadRule(idn)).not.toBe(true)
    expect(payloadRule('ivan@primer.ru')).toBe(true)
    // Таймаут — 20 с: тест поднимает весь пакет Payload (`await import`),
    // а под параллельной нагрузкой витрины он не укладывался в стандартные
    // 5 с и краснел по таймауту, а не по существу. Проверка от этого не
    // меняется — меняется только бюджет времени.
  }, 20_000)
})

describe('takeThrottleSlot', () => {
  it('пускает до лимита и режет после', () => {
    const store = new Map<string, number[]>()
    for (let i = 0; i < 5; i++) expect(takeThrottleSlot(store, 'ip', i * 1000)).toBe(true)
    expect(takeThrottleSlot(store, 'ip', 5000)).toBe(false)
  })

  it('окно уезжает — слоты возвращаются', () => {
    const store = new Map<string, number[]>()
    for (let i = 0; i < 5; i++) takeThrottleSlot(store, 'ip', 0)
    expect(takeThrottleSlot(store, 'ip', WINDOW_MS + 1)).toBe(true)
  })

  it('ведра по ключам независимы', () => {
    const store = new Map<string, number[]>()
    for (let i = 0; i < 5; i++) takeThrottleSlot(store, 'a', 0)
    expect(takeThrottleSlot(store, 'b', 0)).toBe(true)
    expect(takeThrottleSlot(store, 'a', 0)).toBe(false)
  })
})

// ⚠️ ПАМЯТЬ СТОРА (замер 01.12, промт КАРМАНА #524). Ключ стора — первый
// элемент `X-Forwarded-For`, то есть задаётся клиентом, и число ключей ничем
// не ограничено. Раньше ключ ещё и никогда не удалялся из `Map` — стор рос
// монотонно и навсегда, а на страницах письма троттлинг срабатывает ДО
// проверки токена (то есть стоит ноль усилий).
describe('память стора троттлинга', () => {
  it('протухшие ключи освобождаются: ключ без попыток в окне равносилен отсутствующему', () => {
    const store = new Map<string, number[]>()
    takeThrottleSlot(store, 'ip-1', 0)
    takeThrottleSlot(store, 'ip-2', 0)
    expect(store.size).toBe(2)
    // Через окно попыток нет ни у кого — хранить нечего.
    takeThrottleSlot(store, 'ip-3', WINDOW_MS + 1)
    expect(store.size).toBe(1)
    expect(store.has('ip-1')).toBe(false)
    expect(store.has('ip-2')).toBe(false)
    expect(store.has('ip-3')).toBe(true)
  })

  it('уборка не меняет ничьих прав: ключ с окрыми попытками лимит держит', () => {
    const store = new Map<string, number[]>()
    for (let i = 0; i < 5; i++) takeThrottleSlot(store, 'ip', 0)
    expect(takeThrottleSlot(store, 'ip', WINDOW_MS + 1)).toBe(true)
    // А вот ключ, чьи попытки вышли из окна, снова пуст — лимит с нуля.
    for (let i = 0; i < 5; i++) takeThrottleSlot(store, 'ip', WINDOW_MS + 1)
    expect(takeThrottleSlot(store, 'ip', WINDOW_MS + 1)).toBe(false)
  })

  it('число ключей ограничено потолком', () => {
    const store = new Map<string, number[]>()
    const many = THROTTLE_MAX_KEYS + 500
    for (let i = 0; i < many; i++) takeThrottleSlot(store, `ip-${i}`, 0)
    expect(store.size).toBeLessThanOrEqual(THROTTLE_MAX_KEYS)
  })

  it('до потолка поведение прежнее: никого не вытесняем, лимиты держатся', () => {
    // ⚠️ Это и есть главная гарантия: пока ключей меньше потолка (то есть при
    // честном трафике), ни один ключ не вытесняется и поведение троттлинга
    // ровно прежнее.
    const store = new Map<string, number[]>()
    for (let i = 0; i < 100; i++) takeThrottleSlot(store, `ip-${i}`, 0)
    expect(store.size).toBe(100)
    for (let i = 0; i < 5; i++) takeThrottleSlot(store, 'ip-0', 0)
    expect(takeThrottleSlot(store, 'ip-0', 0)).toBe(false)
  })

  it('при переполнении вытесняется самый давний ключ', () => {
    const store = new Map<string, number[]>()
    takeThrottleSlot(store, 'давно-проходил', 0)
    let last = ''
    for (let i = 0; i < THROTTLE_MAX_KEYS + 50; i++) {
      last = `свежий-${i}`
      takeThrottleSlot(store, last, 1000)
    }
    expect(store.has('давно-проходил')).toBe(false)
    expect(store.has(last)).toBe(true)
    expect(store.size).toBeLessThanOrEqual(THROTTLE_MAX_KEYS)
  })
})

describe('tokens', () => {
  it('токены уникальны и длинные', () => {
    const tokens = new Set([mintToken(), mintToken(), mintToken()])
    expect(tokens.size).toBe(3)
    for (const token of tokens) expect(token).toMatch(/^[0-9a-f]{64}$/)
  })

  it('хэш детерминирован и не содержит токен', () => {
    const token = mintToken()
    expect(hashToken(token)).toBe(hashToken(token))
    expect(hashToken(token)).not.toContain(token.slice(0, 8))
    expect(hashToken(token)).toHaveLength(64)
  })
})

describe('clientIp', () => {
  it('берёт первый адрес из цепочки', () => {
    expect(clientIp('1.2.3.4, 5.6.7.8')).toBe('1.2.3.4')
  })

  it('пусто и мусор — общая корзина', () => {
    expect(clientIp(null)).toBe('unknown')
    expect(clientIp('')).toBe('unknown')
    expect(clientIp('x'.repeat(100))).toBe('unknown')
  })
})

describe('buildConfirmEmail', () => {
  it('письмо содержит обе ссылки и обещание одного письма', () => {
    const token = 'abc123'
    const { subject, text } = buildConfirmEmail('https://example.invalid', token)
    expect(subject).not.toBe('')
    expect(text).toContain(confirmUrl('https://example.invalid', token))
    expect(text).toContain(unsubscribeUrl('https://example.invalid', token))
    expect(text).toContain('Письмо будет одно')
    expect(text).toContain('7 дней')
  })

  // ⚠️ ПОБАЙТНАЯ СВЕРКА «СТАРОЕ vs НОВОЕ» (промт КАРМАНА #1448). Адреса ссылок
  // в письме теперь берутся из владельца (`lib/apiRoutes.ts`), а прежде были
  // написаны руками. Это единственные адреса, которые уходят ЖИВОМУ
  // человеку: опечатка здесь ломает подтверждение подписки молча (письмо
  // приходит, ссылка ведёт в никуда), поэтому адрес закреплён посимвольно.
  it('ссылки в письме — символ в символ как прежде', () => {
    expect(confirmUrl('https://example.invalid', 'abc123')).toBe(
      'https://example.invalid/api/notify/confirm?token=abc123',
    )
    expect(unsubscribeUrl('https://example.invalid', 'abc123')).toBe(
      'https://example.invalid/api/notify/unsubscribe?token=abc123',
    )
  })
})

describe('страница ответа на ссылку из письма', () => {
  it('одна разметка на оба роута: заголовок, текст и ссылка на главную', async () => {
    const res = notifyPage('Готово', 'Позовём вас на ярмарку')
    expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8')
    const html = await res.text()
    expect(html).toContain('<title>Готово</title>')
    expect(html).toContain('<h1>Готово</h1>')
    expect(html).toContain('Позовём вас на ярмарку')
    expect(html).toContain('<a href="/">На главную</a>')
  })
})

// Формат токена, поиск по хэшу и троттлинг — общими для обоих роутов письма
// (подтверждение и отписка). Раньше это было написано в каждом роуте отдельно:
// правка одного оставляла другой старым.
describe('токен из письма', () => {
  it('формат токена — 32 байта в hex', () => {
    expect(isTokenFormat(mintToken())).toBe(true)
    expect(isTokenFormat('')).toBe(false)
    expect(isTokenFormat('abc')).toBe(false)
    expect(isTokenFormat('z'.repeat(64))).toBe(false)
  })

  it('поиск идёт по хэшу токена, а не по самому токену', async () => {
    const token = mintToken()
    const seen: { where: unknown }[] = []
    const finder: SubscriberFinder = {
      find: async (args) => {
        seen.push({ where: args.where })
        return { docs: [{ id: 7, status: 'pending' }] }
      },
    }

    const row = await findSubscriberByToken(finder, token)

    expect(row).toEqual({ id: 7, status: 'pending' })
    expect(JSON.stringify(seen[0]!.where)).toContain(hashToken(token))
    expect(JSON.stringify(seen[0]!.where)).not.toContain(token)
  })

  it('нет строки — тоже undefined, а не исключение', async () => {
    const finder: SubscriberFinder = { find: async () => ({ docs: [] }) }
    expect(await findSubscriberByToken(finder, mintToken())).toBeUndefined()
  })
})

// ── Поиск строки подписчика — одно правило (промт КАРМАНА #935) ──────────────
//
// ⚠️ ЗАЧЕМ. Поиск подписчика был написан дважды: по хэшу токена (маршруты
// письма) и по адресу (роут подписки, копия прямо в файле роута). Две копии
// одного правила разъезжаются при первой же правке, а правило «как найти
// строку подписчика» — то самое, где разъезд дороже всего: по нему работают
// подтверждение и отписка по ссылке из письма.

describe('поиск подписчика по адресу', () => {
  it('идёт по тому же правилу, что и поиск по токену', async () => {
    const seen: unknown[] = []
    const finder: SubscriberFinder = {
      find: async (args) => {
        seen.push(args)
        return { docs: [{ id: 7, status: 'pending', tokenHash: 'a'.repeat(64) }] }
      },
    }

    const row = await findSubscriberByEmail(finder, 'ivan@example.invalid')

    expect(row).toEqual({ id: 7, status: 'pending', tokenHash: 'a'.repeat(64) })
    expect(seen[0]).toEqual({
      collection: 'subscribers',
      where: { email: { equals: 'ivan@example.invalid' } },
      limit: 1,
      overrideAccess: true,
    })
  })

  it('нет строки — undefined', async () => {
    const finder: SubscriberFinder = { find: async () => ({ docs: [] }) }
    expect(await findSubscriberByEmail(finder, 'ivan@example.invalid')).toBeUndefined()
  })

  it('поиск по токену и по адресу бьют в одну коллекцию тем же запросом', async () => {
    const seen: unknown[] = []
    const finder: SubscriberFinder = {
      find: async (args) => {
        seen.push(args)
        return { docs: [] }
      },
    }

    await findSubscriberByToken(finder, mintToken())
    await findSubscriberByEmail(finder, 'ivan@example.invalid')

    expect((seen[0] as { collection: string }).collection).toBe('subscribers')
    expect((seen[1] as { collection: string }).collection).toBe('subscribers')
    expect(seen[0]).toMatchObject({ limit: 1, overrideAccess: true })
    expect(seen[1]).toMatchObject({ limit: 1, overrideAccess: true })
  })
})

describe('троттлинг роутов письма', () => {
  it('до лимита — проход, после — страница отказа', () => {
    const store = new Map<string, number[]>()
    for (let i = 0; i < 30; i++) expect(throttleGuard(store, '1.2.3.4', 0)).toBeNull()

    const blocked = throttleGuard(store, '1.2.3.4', 0)
    expect(blocked).not.toBeNull()
    expect(blocked!.headers.get('content-type')).toBe('text/html; charset=utf-8')
  })

  it('ведра по IP независимы', () => {
    const store = new Map<string, number[]>()
    for (let i = 0; i < 30; i++) throttleGuard(store, '1.2.3.4', 0)
    expect(throttleGuard(store, '5.6.7.8', 0)).toBeNull()
  })
})

// Откат токена после неудачной отправки письма: поворот токена на новый (под
// новое письмо) не должен убивать ссылку из ПРЕЖНЕГО письма.
describe('откат токена подписчика', () => {
  it('прежний токен возвращается в строку', async () => {
    const seen: unknown[] = []
    const updater: SubscriberUpdater = {
      update: async (args) => {
        seen.push(args)
        return {}
      },
    }

    const ok = await restoreSubscriberToken(updater, 7, 'a'.repeat(64))

    expect(ok).toBe(true)
    expect(seen[0]).toEqual({
      collection: 'subscribers',
      id: 7,
      data: { tokenHash: 'a'.repeat(64) },
      overrideAccess: true,
    })
  })

  it('прежнего токена нет — откатывать нечего', async () => {
    const updater: SubscriberUpdater = { update: async () => ({}) }
    expect(await restoreSubscriberToken(updater, 7, null)).toBe(false)
  })

  it('отказ при откате не ломает ответ и виден в журнале', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const updater: SubscriberUpdater = {
      update: async () => {
        throw new Error('база недоступна')
      },
    }
    expect(await restoreSubscriberToken(updater, 7, 'a'.repeat(64))).toBe(false)
    expect(error).toHaveBeenCalledOnce()
    error.mockRestore()
  })
})

// ── Откат не задевает строку, которую занял другой запрос (промт КАРМАНА #1459) ─
//
// ⚠️ ЧТО БЫЛО (замер 09.12). Откат смотрел только на то, КАК строка появилась:
// «создали её мы → удалить», «повернули токен → вернуть прежний». То есть строка
// считалась НАШЕЙ — а она не обязана наша.
//
// Две заявки одного адреса идут рядом (двойной клик по «Сохранить», повтор
// запроса): вторая находит строку первой, поворачивает токен и уходит письмом
// со ссылкой. Если у ПЕРВОЙ заявки письмо не ушло (отказ SMTP), прежний откат
// УДАЛЯЛ строку — то есть удалял строку, на которой стоит живая ссылка из
// письма второй заявки. Человек нажимал ссылку из письма — и видел «Ссылка
// недействительна».
//
// С откатом токена — то же: первая заявка возвращала ПРЕЖНИЙ токен поверх
// токена второй заявки, то есть снова гасила её ссылку.

const OURS = 'a'.repeat(64)
const THEIRS = 'b'.repeat(64)
const PREVIOUS = 'c'.repeat(64)

describe('план отката', () => {
  it('строку, которую занял другой запрос, не трогаем', () => {
    expect(
      subscriberRollback({
        currentTokenHash: THEIRS,
        ourTokenHash: OURS,
        previousTokenHash: PREVIOUS,
        created: true,
      }),
    ).toEqual({ action: 'keep' })
  })

  it('свою свежесозданную строку — удаляем', () => {
    expect(
      subscriberRollback({
        currentTokenHash: OURS,
        ourTokenHash: OURS,
        previousTokenHash: null,
        created: true,
      }),
    ).toEqual({ action: 'delete' })
  })

  it('свою строку с повёрнутым токеном — возвращаем прежний токен', () => {
    expect(
      subscriberRollback({
        currentTokenHash: OURS,
        ourTokenHash: OURS,
        previousTokenHash: PREVIOUS,
        created: false,
      }),
    ).toEqual({ action: 'restore', tokenHash: PREVIOUS })
  })

  it('строки нет — ничего не трогаем', () => {
    expect(
      subscriberRollback({
        currentTokenHash: null,
        ourTokenHash: OURS,
        previousTokenHash: PREVIOUS,
        created: true,
      }),
    ).toEqual({ action: 'keep' })
  })

  it('прежнего токена нет — откатывать нечего', () => {
    expect(
      subscriberRollback({
        currentTokenHash: OURS,
        ourTokenHash: OURS,
        previousTokenHash: null,
        created: false,
      }),
    ).toEqual({ action: 'keep' })
  })
})

describe('откат после неудачного письма', () => {
  const storeWith = (
    docs: unknown[],
    sink: { deleted: unknown[]; updated: unknown[] },
  ): SubscriberRollbackStore => ({
    find: async () => ({ docs }),
    delete: async (args) => {
      sink.deleted.push(args)
      return {}
    },
    update: async (args) => {
      sink.updated.push(args)
      return {}
    },
  })

  it('строку, которую занял другой запрос, не удаляет', async () => {
    const sink = { deleted: [] as unknown[], updated: [] as unknown[] }
    const store = storeWith([{ id: 7, tokenHash: THEIRS }], sink)

    const outcome = await rollbackSubscriberAfterMailFailure(store, {
      id: 7,
      ourTokenHash: OURS,
      previousTokenHash: null,
      created: true,
    })

    expect(outcome).toBe('kept')
    expect(sink.deleted).toEqual([])
  })

  it('свою свежесозданную строку — удаляет', async () => {
    const sink = { deleted: [] as unknown[], updated: [] as unknown[] }
    const store = storeWith([{ id: 7, tokenHash: OURS }], sink)

    const outcome = await rollbackSubscriberAfterMailFailure(store, {
      id: 7,
      ourTokenHash: OURS,
      previousTokenHash: null,
      created: true,
    })

    expect(outcome).toBe('deleted')
    expect(sink.deleted).toEqual([
      { collection: 'subscribers', id: 7, overrideAccess: true },
    ])
  })

  it('прежний токен возвращается, пока строка ещё наша', async () => {
    const sink = { deleted: [] as unknown[], updated: [] as unknown[] }
    const store = storeWith([{ id: 7, tokenHash: OURS }], sink)

    const outcome = await rollbackSubscriberAfterMailFailure(store, {
      id: 7,
      ourTokenHash: OURS,
      previousTokenHash: PREVIOUS,
      created: false,
    })

    expect(outcome).toBe('restored')
    expect(sink.updated).toEqual([
      {
        collection: 'subscribers',
        id: 7,
        data: { tokenHash: PREVIOUS },
        overrideAccess: true,
      },
    ])
  })

  it('отказ при удалении не ломает ответ и виден в журнале', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const store: SubscriberRollbackStore = {
      find: async () => ({ docs: [{ id: 7, tokenHash: OURS }] }),
      delete: async () => {
        throw new Error('строка уже удалена')
      },
      update: async () => ({}),
    }

    const outcome = await rollbackSubscriberAfterMailFailure(store, {
      id: 7,
      ourTokenHash: OURS,
      previousTokenHash: null,
      created: true,
    })

    expect(outcome).toBe('failed')
    expect(error).toHaveBeenCalledOnce()
    error.mockRestore()
  })
})

