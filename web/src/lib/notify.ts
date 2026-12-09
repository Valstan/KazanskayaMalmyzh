import { createHash, randomBytes } from 'node:crypto'

// Только тип: рантайма не добавляет, файл по-прежнему проверяется тестами без БД.
import type { Where } from 'payload'

import {
  SUBSCRIBER_TOKEN_HASH_FIELD,
  type SubscriberFields,
} from '../fields/subscribers'
import { API_ROUTES } from './apiRoutes'
import { NEXT_FEST_YEAR } from './site'
import { errorAsIs } from './errors'

// Чистая логика списка «позвать на дату» (вскрытие 08.10): без БД и SMTP,
// всё внешнее инжектится — поэтому тестируется без поднятия сервера.
// Маршруты в `web/src/app/api/notify/*` — тонкие обёртки над этим модулем.
//
// ⚠️ ЛОВУШКА ДЛЯ БОТОВ ЖИВЁТ ОТДЕЛЬНО (`lib/notifyHoneypot.ts`, промт КАРМАНА
// #1454): её имя нужно и браузеру (форма — клиентский компонент), и серверу
// (маршрут подписки), а этот модуль тянет `node:crypto` — в бандл браузера он
// не годится. Поэтому имя поля ловушки и условие её срабатывания — в листе
// без рантайм-зависимостей, и второй путь импорта у правила нет.

/**
 * Откуда пришли — ЗНАЧЕНИЕ поля «Откуда пришли» у строки подписчика.
 *
 * ⚠️ ЭТО ЗНАЧЕНИЕ, А НЕ ИМЯ ПОЛЯ. Имя поля — в общем месте
 * (`fields/subscribers.ts` → `SUBSCRIBER_SOURCE_FIELD`); значение и имя — разные
 * контракты (как `FACT_SOURCE_SELF` и имя поля факта). Раньше значение было
 * написано руками в маршруте подписки, а имя поля — в объявлении коллекции, то
 * есть написание места формы разъезжалось бы с объявлением молча.
 */
export const SUBSCRIBER_SOURCE_SITE_FORM = 'site-form'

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
 * Потолок на число ключей в сторе троттлинга.
 *
 * ⚠️ ПОЧЕМУ ПОТОЛОК (замер 01.12, промт КАРМАНА #524). Ключ стора — это
 * `clientIp`, то есть ПЕРВЫЙ элемент `X-Forwarded-For`: значение, которое
 * задаёт клиент (nginx дописывает реальный адрес в конец списка). Число ключей
 * ничем не ограничено, а раньше ключ вообще никогда не удалялся из `Map` — то
 * есть стор рос монотонно и навсегда. На страницах письма троттлинг срабатывает
 * ДО проверки токена, то есть стоит ноль усилий: тысячи запросов с разными
 * подделёнными адресами — и память процесса растёт на боксе, который делится с
 * соседями.
 *
 * Потолок выбран с запасом: честный трафик (десятки адресов) до него не
 * доходит, а рост памяти становится ограниченным.
 */
export const THROTTLE_MAX_KEYS = 5_000

/**
 * Уборка стора: протухшие ключи — прочь, при переполнении — вытесняем самые
 * старые.
 *
 * ⚠️ Протухший ключ (все отметки вне окна) равносилен отсутствующему: по нему
 * и так ноль попыток в окне. Поэтому его удаление НЕ меняет ничьих прав — это
 * чистка памяти, а не изменение поведения.
 *
 * Вытеснение при переполнении — единственное место, где чьи-то права могут
 * измениться: вытесненный ключ теряет историю и получает свежий лимит. Поэтому
 * потолок большой, а вытесняется самый старый ключ (самый давний последний
 * заход), и ключ текущего запроса не вытесняется никогда.
 */
export const pruneThrottleStore = (
  store: ThrottleStore,
  now: number,
  windowMs: number = WINDOW_MS,
  keepKey?: string,
): void => {
  for (const [key, stamps] of store) {
    if (stamps.length === 0) {
      store.delete(key)
      continue
    }
    // Отметки добавляются по возрастанию времени, поэтому последняя — самая
    // свежая. Если и она вне окна, то вне окна все: ключ удаляем целиком.
    const last = stamps[stamps.length - 1] as number
    if (now - last >= windowMs) store.delete(key)
  }
  if (store.size < THROTTLE_MAX_KEYS) return
  const oldestFirst = [...store.entries()]
    .filter(([key]) => key !== keepKey)
    .sort((a, b) => (a[1][a[1].length - 1] as number) - (b[1][b[1].length - 1] as number))
  for (const [key] of oldestFirst) {
    if (store.size < THROTTLE_MAX_KEYS) break
    store.delete(key)
  }
}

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
  // Уборка — до проверки: ключи без попыток в окне память не держат.
  pruneThrottleStore(store, now, windowMs, key)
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

/** Строка подписчика в том виде, как её видят маршруты письма и подписки. */
export type SubscriberRow = {
  id: string | number
} & SubscriberFields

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
 * Поиск строки подписчика по условию — ОДНО место.
 *
 * ⚠️ ПОЧЕМУ (промт КАРМАНА #935). Поиск подписчика был написан дважды: здесь —
 * по хэшу токена (`findSubscriberByToken`, для маршрутов письма), и второй раз —
 * в самом роуте подписки (`findSubscriber`, по адресу). Две копии одного
 * правила разъезжаются при первой же правке, а правило «как найти строку
 * подписчика» — то самое, где разъезд стоит дороже всего: по нему работают
 * подтверждение и отписка по ссылке из письма.
 *
 * Теперь условие задаёт вызывающий, а запрос и разбор ответа — здесь.
 */
export const findSubscriberWhere = async (
  finder: SubscriberFinder,
  where: Where,
): Promise<SubscriberRow | undefined> => {
  const found = await finder.find({
    collection: 'subscribers',
    where,
    limit: 1,
    overrideAccess: true,
  })
  return found.docs[0] as SubscriberRow | undefined
}

/**
 * Поиск подписчика по токену из письма. Токен сверяется по хэшу: сам токен в
 * базе не лежит.
 *
 * Раньше поиск был написан одинаково в двух роутах (подтверждение и отписка) —
 * правка одного оставляла другой старым.
 *
 * ⚠️ Имя поля «Хэш токена» — из общего места (`fields/subscribers.ts` →
 * `SUBSCRIBER_TOKEN_HASH_FIELD`): по этому имени ищется строка подписчика, то
 * есть по нему работают ссылки из письма. Раньше имя было написано руками и
 * в объявлении коллекции, и здесь, и в маршруте подписки — разъезд был
 * МОЛЧАЛИВЫЙ: переименование поля не роняет сайт, а ссылки из писем просто
 * перестают находить строку (промт КАРМАНА #1232).
 */
export const findSubscriberByToken = async (
  finder: SubscriberFinder,
  token: string,
): Promise<SubscriberRow | undefined> =>
  findSubscriberWhere(finder, { [SUBSCRIBER_TOKEN_HASH_FIELD]: { equals: hashToken(token) } })

/**
 * Поиск подписчика по адресу — тем же правилом, что и по токену.
 *
 * Адрес приходит уже нормализованным (`normalizeEmail`: обрезанные края,
 * нижний регистр), то есть ровно в том виде, в каком он лежит в базе.
 */
export const findSubscriberByEmail = async (
  finder: SubscriberFinder,
  email: string,
): Promise<SubscriberRow | undefined> =>
  findSubscriberWhere(finder, { email: { equals: email } })

/**
 * Поиск строки подписчика по id — тем же правилом, что по токену и по адресу.
 *
 * ⚠️ Нужен откату: откат должен увидеть, ЧТО в строке СЕЙЧАС (какой токен в
 * ней лежит), а не полагаться на то, что помнит сам (см.
 * `rollbackSubscriberAfterMailFailure`).
 */
export const findSubscriberById = async (
  finder: SubscriberFinder,
  id: string | number,
): Promise<SubscriberRow | undefined> =>
  findSubscriberWhere(finder, { id: { equals: id } })

/**
 * IP для троттлинга: первый из X-Forwarded-For, иначе общая корзина.
 *
 * ⚠️ Первый элемент списка задаёт клиент (nginx дописывает реальный адрес в
 * конец), то есть доверия к нему нет — вопрос доверия к заголовку открыт и ждёт
 * замера на боксе (пункт в `docs/PENDING_FOLLOWUPS.md`). Здесь он закрыт со
 * стороны памяти: стор ограничен по числу ключей (см. `THROTTLE_MAX_KEYS`).
 */
export const clientIp = (forwardedFor: string | null): string => {
  const first = (forwardedFor ?? '').split(',')[0]?.trim() ?? ''
  if (!first || first.length > 64) return 'unknown'
  return first
}

export const confirmUrl = (siteUrl: string, token: string): string =>
  `${siteUrl}${API_ROUTES.notifyConfirm}?token=${token}`

export const unsubscribeUrl = (siteUrl: string, token: string): string =>
  `${siteUrl}${API_ROUTES.notifyUnsubscribe}?token=${token}`

export const buildConfirmEmail = (
  siteUrl: string,
  token: string,
): { subject: string; text: string } => ({
  subject: `Подтвердите: позвать вас на Ярмарку Казанскую — ${NEXT_FEST_YEAR}`,
  text: [
    'Вы оставили эту почту на сайте Ярмарки Казанской, чтобы мы позвали вас,',
    `когда объявят дату праздника ${NEXT_FEST_YEAR} года. Письмо будет одно.`,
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
    data: { [SUBSCRIBER_TOKEN_HASH_FIELD]: string }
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
      data: { [SUBSCRIBER_TOKEN_HASH_FIELD]: previousTokenHash },
      overrideAccess: true,
    })
    return true
  } catch (error) {
    // Откат не должен ломать ответ: человек всё равно получит 502 и сможет
    // оставить адрес заново.
    console.error(
      '[notify] прежний токен не восстановлен:',
      errorAsIs(error),
    )
    return false
  }
}

/**
 * Минимум от payload для отката строки подписчика: найти строку, удалить её,
 * вернуть прежний токен.
 */
export type SubscriberRollbackStore = {
  find: (args: {
    collection: 'subscribers'
    where: Where
    limit: number
    overrideAccess: true
  }) => Promise<{ docs: unknown[] }>
  delete: (args: {
    collection: 'subscribers'
    id: string | number
    overrideAccess: true
  }) => Promise<unknown>
  update: (args: {
    collection: 'subscribers'
    id: string | number
    data: { [SUBSCRIBER_TOKEN_HASH_FIELD]: string }
    overrideAccess: true
  }) => Promise<unknown>
}

/**
 * Что делать со строкой подписчика, когда письмо не ушло.
 *
 * ⚠️ ЧТО БЫЛО (промт КАРМАНА #1459, замер 09.12). Откат смотрел только на то,
 * КАК строка появилась: «создали её мы → удалить», «повернули токен → вернуть
 * прежний». То есть откат считал, что строка ДО СИХ ПОР наша.
 *
 * А она не обязана наша. Две заявки одного адреса идут рядом (двойной клик по
 * «Сохранить», повтор запроса): вторая находит строку первой, поворачивает
 * токен и уходит письму со ссылкой. Если у ПЕРВОЙ заявки письмо не ушло
 * (отказ SMTP — у боевого SMTP это случается), её откат УДАЛЯЛ строку — то
 * есть удалял строку, на которой уже стоит живая ссылка из письма второй
 * заявки. Человек нажимает ссылку из письма — и видит «Ссылка недействительна».
 *
 * С откатом токена — то же самое: первая заявка возвращала ПРЕЖНИЙ токен
 * поверх токена второй заявки, то есть снова гасила её ссылку.
 *
 * ⚠️ ПРАВИЛО ОДНО. Откат трогает строку ТОЛЬКО если она всё ещё наша — то
 * есть если токен в строке тот, который поставили мы. Строку, которую занял
 * другой запрос, не трогаем вовсе: там стоит ссылка из чужого письма, и
 * сломать её — значит отнять у человека подтверждение.
 */
export type SubscriberRollbackPlan =
  | { action: 'delete' }
  | { action: 'restore'; [SUBSCRIBER_TOKEN_HASH_FIELD]: string }
  | { action: 'keep' }

/** План отката — чистая функция (без БД), поэтому его можно проверить тестом. */
export const subscriberRollback = (params: {
  /** Токен в строке СЕЙЧАС; `null` — строки нет. */
  currentTokenHash: string | null
  /** Токен, который поставили мы. */
  ourTokenHash: string
  /** Токен, который был до нас (тот, к которому возвращаем). */
  previousTokenHash: string | null
  /** Строку создали мы (тогда её откатываем удалением). */
  created: boolean
}): SubscriberRollbackPlan => {
  // Строку забрал другой запрос — или её уже нет. Не трогаем: на ней может
  // стоять живая ссылка из чужого письма.
  if (params.currentTokenHash !== params.ourTokenHash) return { action: 'keep' }
  if (params.created) return { action: 'delete' }
  // Прежнего токена нет — возвращать нечего (прежнее поведение: отката нет).
  if (!params.previousTokenHash) return { action: 'keep' }
  // Имя поля — из владельца (`fields/subscribers.ts`): переименование поля
  // должно ломать СБОРКУ, а не тишину в рантайме.
  return { action: 'restore', [SUBSCRIBER_TOKEN_HASH_FIELD]: params.previousTokenHash }
}

/** Что фактически сделал откат. */
export type SubscriberRollbackOutcome = 'deleted' | 'restored' | 'kept' | 'failed'

/**
 * Откат строки подписчика после того, как письмо не ушло.
 *
 * ⚠️ ШАГ «УВИДЕТЬ, ЧТО В СТРОКЕ СЕЙЧАС» — НОВЫЙ. Раньше откат сразу удалял
 * строку (или возвращал прежний токен), то есть гасил ссылку из письма, если
 * её успела взять другая заявка. Теперь сначала читаем строку и спрашиваем
 * правило (`subscriberRollback`): наша она ещё или нет.
 *
 * Граница честно названа: между чтением и записью есть окно, и «занятая
 * только что» строка может быть занята именно в этом окне. Наш сервер — один
 * процесс (бокс, Next), и та же самая граница названа у очереди записи фактов
 * (`lib/profile.ts` → `withFactWriteLock`): полное закрытие требует
 * уникального индекса на пару (`esaSub`, `factKey`) — а это миграция схемы
 * прод-БД, то есть слово владельца.
 */
export const rollbackSubscriberAfterMailFailure = async (
  store: SubscriberRollbackStore,
  params: {
    id: string | number
    ourTokenHash: string
    previousTokenHash: string | null
    created: boolean
  },
): Promise<SubscriberRollbackOutcome> => {
  const current = await findSubscriberById(store, params.id)
  const plan = subscriberRollback({
    currentTokenHash: current?.[SUBSCRIBER_TOKEN_HASH_FIELD] ?? null,
    ourTokenHash: params.ourTokenHash,
    previousTokenHash: params.previousTokenHash,
    created: params.created,
  })

  if (plan.action === 'delete') {
    try {
      await store.delete({
        collection: 'subscribers',
        id: params.id,
        overrideAccess: true,
      })
      return 'deleted'
    } catch (error) {
      // Откат не должен ломать ответ: человек всё равно получит 502.
      console.error('[notify] строка подписчика не удалена:', errorAsIs(error))
      return 'failed'
    }
  }

  if (plan.action === 'restore') {
    const restored = await restoreSubscriberToken(store, params.id, plan.tokenHash)
    return restored ? 'restored' : 'failed'
  }

  return 'kept'
}
