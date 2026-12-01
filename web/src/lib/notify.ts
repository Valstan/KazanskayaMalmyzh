import { createHash, randomBytes } from 'node:crypto'

// Только тип: рантайма не добавляет, файл по-прежнему проверяется тестами без БД.
import type { Where } from 'payload'

// Чистая логика списка «позвать на дату» (вскрытие 08.10): без БД и SMTP,
// всё внешнее инжектится — поэтому тестируется без поднятия сервера.
// Маршруты в `web/src/app/api/notify/*` — тонкие обёртки над этим модулем.

// Ловушка для ботов: человек поле не видит и не заполняет, бот — заполняет.
export const HONEYPOT_FIELD = 'company'

const EMAIL_MAX_LENGTH = 254

/** Нормализует адрес или возвращает `null`: формат, длина, пробелы. */
export const normalizeEmail = (input: unknown): string | null => {
  if (typeof input !== 'string') return null
  const email = input.trim().toLowerCase()
  if (email.length < 3 || email.length > EMAIL_MAX_LENGTH) return null
  // Один @, точка в домене, без пробелов. Юникод разрешён (IDN-адреса живые).
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/u.test(email)) return null
  return email
}

/**
 * Правило адреса для поля коллекции — ОДНО на форму и на базу.
 *
 * Поле `subscribers.email` проверяется этой же функцией (см.
 * `collections/Subscribers.ts`), поэтому правила разойтись не могут. Раньше
 * было наоборот: форма проверяла адрес мягко (юникод разрешён), а коллекция —
 * жёстко, правилом Payload `validations.email` (только ASCII-домен). Адрес
 * вроде `иван@вмалмыже.рф` проходил форму, а запись падала
 * `ValidationError` — то есть 500 без объяснения, без сохранения и без
 * письма (замерено 01.12 на правиле Payload 3.90.1).
 *
 * Payload применяет СВОЮ проверку поля только когда у поля нет своей:
 * `fields/config/sanitize.js` — `defaultValidate = validations[field.type]`
 * подставляется лишь при `typeof field.validate === 'undefined'`. Поэтому
 * своё правило на поле — это не «вторая проверка», а единственная: правилом
 * базы стало наше.
 */
export const emailFieldRule = (value: unknown): true | string => {
  if (typeof value !== 'string' || value.trim() === '') return 'Почта обязательна'
  return normalizeEmail(value) ? true : 'Почта не проходит проверку'
}

/** Троттлинг в памяти процесса (рестарт обнуляет — задокументировано). */
export type ThrottleStore = Map<string, number[]>

export const SUBSCRIBE_LIMIT = 5
export const WINDOW_MS = 60 * 60 * 1000

/**
 * Возвращает `true`, если попытка влезает в лимит, и фиксирует её.
 * `now` инжектится ради тестов; в проде — `Date.now()`.
 */
export const takeThrottleSlot = (
  store: ThrottleStore,
  key: string,
  now: number,
  limit: number = SUBSCRIBE_LIMIT,
  windowMs: number = WINDOW_MS,
): boolean => {
  const fresh = (store.get(key) ?? []).filter((ts) => now - ts < windowMs)
  if (fresh.length >= limit) {
    store.set(key, fresh)
    return false
  }
  fresh.push(now)
  store.set(key, fresh)
  return true
}

/** Токен подтверждения/отписки: 256 бит, в письмах — открыто, в БД — только хэш. */
export const mintToken = (): string => randomBytes(32).toString('hex')

export const hashToken = (token: string): string =>
  createHash('sha256').update(token, 'utf8').digest('hex')

/** Формат токена из письма: 32 байта в hex. */
export const isTokenFormat = (token: string): boolean => /^[0-9a-f]{64}$/.test(token)

/** Строка подписчика в том виде, как её видят маршруты письма. */
export type SubscriberRow = { id: string | number; status?: string | null }

/**
 * Минимум от payload, который нужен роутам письма: так логику можно проверить
 * без БД (как `PostFinder` в `lib/ingest.ts`).
 */
export type SubscriberFinder = {
  find: (args: {
    collection: 'subscribers'
    where: Where
    limit: number
    overrideAccess: true
  }) => Promise<{ docs: unknown[] }>
}

/**
 * Поиск подписчика по токену из письма. Токен сверяется по хэшу: сам токен в
 * базе не лежит.
 *
 * Раньше поиск был написан одинаково в двух роутах (подтверждение и отписка) —
 * правка одного оставляла другой старым.
 */
export const findSubscriberByToken = async (
  finder: SubscriberFinder,
  token: string,
): Promise<SubscriberRow | undefined> => {
  const found = await finder.find({
    collection: 'subscribers',
    where: { tokenHash: { equals: hashToken(token) } },
    limit: 1,
    overrideAccess: true,
  })
  return found.docs[0] as SubscriberRow | undefined
}

/** IP для троттлинга: первый из X-Forwarded-For, иначе общая корзина. */
export const clientIp = (forwardedFor: string | null): string => {
  const first = (forwardedFor ?? '').split(',')[0]?.trim() ?? ''
  if (!first || first.length > 64) return 'unknown'
  return first
}

export const confirmUrl = (siteUrl: string, token: string): string =>
  `${siteUrl}/api/notify/confirm?token=${token}`

export const unsubscribeUrl = (siteUrl: string, token: string): string =>
  `${siteUrl}/api/notify/unsubscribe?token=${token}`

export const buildConfirmEmail = (
  siteUrl: string,
  token: string,
): { subject: string; text: string } => ({
  subject: 'Подтвердите: позвать вас на Ярмарку Казанскую — 2027',
  text: [
    'Вы оставили эту почту на сайте Ярмарки Казанской, чтобы мы позвали вас,',
    'когда объявят дату праздника 2027 года. Письмо будет одно.',
    '',
    `Подтвердить: ${confirmUrl(siteUrl, token)}`,
    '',
    'Если это были не вы — ничего не делать: неподтверждённая заявка удалится',
    'через 7 дней. Удалить сразу:',
    unsubscribeUrl(siteUrl, token),
  ].join('\n'),
})

/**
 * Страница ответа на действие с ссылкой из письма (подтверждение, отписка).
 *
 * Разметка была написана одинаково в двух роутах — правка одного оставляла
 * второй старым, и страницы расходились. Теперь она одна.
 */
export const notifyPage = (title: string, text: string): Response => {
  const html = [
    '<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${title}</title></head><body><main style="max-width:40rem;margin:4rem auto;padding:0 1rem;font-family:sans-serif">`,
    `<h1>${title}</h1><p>${text}</p><p><a href="/">На главную</a></p>`,
    '</main></body></html>',
  ].join('')
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } })
}

/**
 * Троттлинг маршрутов письма: один IP — не больше `limit` попыток в час.
 *
 * Возвращает страницу отказа, если место не досталось, и `null` — если можно
 * продолжать. Раньше это было написано одинаково в двух роутах, вместе с
 * текстом отказа: правка одного оставляла второй старым (та же болезнь, что
 * была с разметкой страницы письма).
 */
export const throttleGuard = (
  store: ThrottleStore,
  forwardedFor: string | null,
  now: number,
  limit = 30,
): Response | null => {
  const ip = clientIp(forwardedFor)
  if (takeThrottleSlot(store, ip, now, limit)) return null
  return notifyPage('Слишком много попыток', 'Подождите час и попробуйте снова.')
}

/** Минимум от payload для отката токена: так логику можно проверить без БД. */
export type SubscriberUpdater = {
  update: (args: {
    collection: 'subscribers'
    id: string | number
    data: { tokenHash: string }
    overrideAccess: true
  }) => Promise<unknown>
}

/**
 * Откат токена подписчика после того, как письмо не ушло.
 *
 * ⚠️ ЗАЧЕМ (разбор #498): у прежней pending-строки токен поворачивается на
 * новый — под новый tokenHash, который уходит в письме. Если письмо не
 * ушло, поворот остаётся, а письма с новым токеном человек не получил. То
 * есть ссылка из ПЕРВОГО письма (которую он получил и по которой мог уже
 * прийти) перестаёт работать: в базе лежит новый хэш, а старый больше не
 * совпадает. Отказ SMTP ломал подтверждение безвозвратно — при том, что
 * письмо могло уйти ещё через минуту.
 *
 * Откат возвращает ПРЕЖНИЙ токен: ссылка из первого письма снова работает, а
 * повторная заявка повернёт токен заново.
 */
export const restoreSubscriberToken = async (
  updater: SubscriberUpdater,
  id: string | number,
  previousTokenHash: string | null,
): Promise<boolean> => {
  if (!previousTokenHash) return false
  try {
    await updater.update({
      collection: 'subscribers',
      id,
      data: { tokenHash: previousTokenHash },
      overrideAccess: true,
    })
    return true
  } catch (error) {
    // Откат не должен ломать ответ: человек всё равно получит 502 и сможет
    // оставить адрес заново.
    console.error(
      '[notify] прежний токен не восстановлен:',
      error instanceof Error ? error.message : error,
    )
    return false
  }
}
