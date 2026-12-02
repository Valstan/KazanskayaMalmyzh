import { NextRequest } from 'next/server'
import { beforeAll, describe, expect, it } from 'vitest'

import { POST as ingestPost } from '../app/api/ingest/posts/route'
import { POST as saveFact } from '../app/api/profile/facts/route'
import { POST as subscribe } from '../app/api/notify/subscribe/route'
import { sealSession, SESSION_COOKIE } from './auth/session'
import { readJsonBody } from './jsonBody'

// Тело запроса: `null` — валидный JSON, но НЕ объект.
//
// ⚠️ ЧТО ЗДЕСЯ ЛОВИМ (промт КАРМАНА #887, замер 02.12): `JSON.parse('null')`
// даёт `null` и НЕ бросает исключение — значит `catch` вокруг разбора не
// срабатывал, и дальше обращение к полю тела (`body.email`, `body.key`,
// `body.vkPostId`) падало `TypeError: Cannot read properties of null`.
// Клиентский 400 превращался в 500 на трёх маршрутах.
//
// ⚠️ ПРОВЕРЯЕМ НАСТОЯЩИЕ МАРШРУТЫ, а не их копию: для этого в
// `vitest.config.ts` добавлен алиас `@payload-config` — тот же, что и в
// `tsconfig.json`. Без БД проверка идёт по ветке «тело не разобрано», то есть
// до обращения к базе.

const SECRET = 'test-secret-for-json-body-887'
const GATEWAY_KEY = 'test-gateway-key-887'

const request = (url: string, body: string, headers: Record<string, string> = {}): Request =>
  new Request(`http://localhost${url}`, { method: 'POST', body, headers })

const sessionCookie = (): string => {
  const sealed = sealSession(
    { sub: 'u-887', email: null, name: null, exp: Math.floor(Date.now() / 1000) + 3600 },
    SECRET,
  )
  return `${SESSION_COOKIE}=${sealed}`
}

beforeAll(() => {
  process.env.PAYLOAD_SECRET = SECRET
  process.env.INGEST_GATEWAY_KEY = GATEWAY_KEY
})

describe('разбор тела запроса', () => {
  it('объект — тело', async () => {
    const parsed = await readJsonBody<{ a?: number }>(request('/x', '{"a":1}'))
    expect(parsed.ok).toBe(true)
    if (parsed.ok) expect(parsed.body.a).toBe(1)
  })

  it('`null` — не тело', async () => {
    expect((await readJsonBody(request('/x', 'null'))).ok).toBe(false)
  })

  it('битый JSON — не тело', async () => {
    expect((await readJsonBody(request('/x', '{'))).ok).toBe(false)
  })

  it('пустое тело — не тело', async () => {
    expect((await readJsonBody(new Request('http://localhost/x', { method: 'POST' }))).ok).toBe(false)
  })
})

describe('маршруты: тело `null` — это 400, а не 500', () => {
  it('подписка на дату', async () => {
    const res = await subscribe(request('/api/notify/subscribe', 'null'))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'invalid-json' })
  })

  it('факт о себе', async () => {
    // Маршрут фактов принимает `NextRequest` — собираем такой же.
    const res = await saveFact(
      new NextRequest('http://localhost/api/profile/facts', {
        method: 'POST',
        body: 'null',
        headers: { cookie: sessionCookie() },
      }),
    )
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'тело запроса не разобрано' })
  })

  it('приём поста от конвейера', async () => {
    const res = await ingestPost(
      request('/api/ingest/posts', 'null', { 'x-gateway-key': GATEWAY_KEY }),
    )
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'invalid JSON body' })
  })
})

describe('маршруты: прежнее поведение сохранено', () => {
  it('битый JSON — 400 с прежним текстом', async () => {
    const res = await subscribe(request('/api/notify/subscribe', '{'))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'invalid-json' })
  })

  it('тело не объект (строка) — прежний отказ по адресу', async () => {
    const res = await subscribe(request('/api/notify/subscribe', '"строка"'))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'invalid-email' })
  })

  it('тело не объект (массив) — прежний отказ по адресу', async () => {
    const res = await subscribe(request('/api/notify/subscribe', '[]'))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'invalid-email' })
  })
})
