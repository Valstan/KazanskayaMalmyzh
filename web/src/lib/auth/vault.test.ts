import http from 'node:http'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { ESA_CLIENT_SECRET_NAME } from './secretNames'
import { ensureSecret, resetVaultCooldown } from './vault'

// Клиент комнаты КАРМАНа (`lib/auth/vault.ts`) — единственный путь, которым
// сайт берёт свой единственный секрет (client_secret клиента ЕСА). Модуль
// был написан без единого теста, а в нём живут ровно те решения, которые
// ломают вход тихо: что считать «значение есть», какой адрес у комнаты,
// когда повторять, а когда не долбить.
//
// Все проверки — на подставных `fetch`/`sleep`/`now`: ни сети, ни таймеров.
//
// ⚠️ ИМЯ СЕКРЕТА — ИЗ ВЛАДЕЛЬЦА (`lib/auth/secretNames.ts`), а не свой литерал
// (промт КАРМАНА #1479). Раньше тест держал СВОЮ копию имени: переименование
// имени в бою оставляло тест зелёным, а allowlist, из которого берётся имя в
// бою, и имя, которое читает конфиг клиента, разъезжались — то есть тест
// проверял не то, что в бою.

const NAME = ESA_CLIENT_SECRET_NAME
const VAULT = 'https://vault.example/api/secrets'

/** Ответ комнаты: 200 и карта секретов. */
const roomOk = (secrets: Record<string, string>): Response =>
  new Response(JSON.stringify({ secrets }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })

/** Окружение комнаты: токен и адрес. */
const envWith = (extra: Record<string, string | undefined> = {}): Record<string, string | undefined> => ({
  SECRETS_TOKEN: 'token',
  SECRETS_VAULT_URL: VAULT,
  ...extra,
})

const noSleep = async (): Promise<void> => {}

afterEach(() => {
  // Кулдаун живёт в модуле (общий на процесс) — между кейсами его снимаем.
  resetVaultCooldown()
})

describe('до-тяг секрета из комнаты', () => {
  it('имя вне allowlist — комната не спрашивается', async () => {
    const fetchImpl = vi.fn()
    const result = await ensureSecret('SECRETS_TOKEN', {
      env: envWith(),
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })
    expect(result.ok).toBe(false)
    expect(result.reason).toBe('not-accepted')
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('значение в окружении — комната не спрашивается', async () => {
    const fetchImpl = vi.fn()
    const result = await ensureSecret(NAME, {
      env: envWith({ [NAME]: 'value' }),
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })
    expect(result.ok).toBe(true)
    expect(result.reason).toBe('already-present')
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('ПУСТОЕ значение в окружении — это не значение: секрет берётся из комнаты', async () => {
    // ⚠️ БЫЛО: «значение есть» проверялось ДВАЖДЫ по-разному — вверху как
    // `env[name]` (истина), а в разборе ответа как `env[key] !== undefined`.
    // То есть пустая строка в env-файле юнита отменяла до-тяг: значение из
    // комнаты пропускалось («systemd сильнее»), секрет не подставлялся,
    // вход отвечал «auth=unavailable» — а в журнале стояло «ответ 200, но
    // значения нет», то есть причина названа неверно.
    const env = envWith({ [NAME]: '' })
    const fetchImpl = vi.fn(async () => roomOk({ [NAME]: 'from-room' }))
    const result = await ensureSecret(NAME, {
      env,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })
    expect(result.ok).toBe(true)
    expect(result.reason).toBe('pulled')
    expect(env[NAME]).toBe('from-room')
  })

  it('адрес комнаты не получает двойной префикс', async () => {
    // Грабля #503: `SECRETS_VAULT_URL` уже заканчивается на `/api/secrets`,
    // и дописывание пути второй раз давало `/api/secrets/api/secrets` → 404.
    const fetchImpl = vi.fn(async (_url: string | URL) => roomOk({ [NAME]: 'from-room' }))
    await ensureSecret(NAME, { env: envWith(), fetchImpl: fetchImpl as unknown as typeof fetch })
    expect(String(fetchImpl.mock.calls[0]?.[0])).toBe(`${VAULT}?key=${NAME}`)
  })

  it('адрес без пути метода — путь добавляется один раз', async () => {
    const fetchImpl = vi.fn(async (_url: string | URL) => roomOk({ [NAME]: 'from-room' }))
    await ensureSecret(NAME, {
      env: envWith({ SECRETS_VAULT_URL: 'https://vault.example' }),
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })
    expect(String(fetchImpl.mock.calls[0]?.[0])).toBe(`https://vault.example/api/secrets?key=${NAME}`)
  })

  it('404 — значения нет, и повторять смысла нет', async () => {
    const fetchImpl = vi.fn(async () => new Response('not found', { status: 404 }))
    const result = await ensureSecret(NAME, {
      env: envWith(),
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })
    expect(result.ok).toBe(false)
    expect(result.reason).toBe('not-in-room')
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('сбой сети — три попытки, потом отказ', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error('сеть отвалилась')
    })
    const result = await ensureSecret(NAME, {
      env: envWith(),
      fetchImpl: fetchImpl as unknown as typeof fetch,
      sleep: noSleep,
    })
    expect(result.ok).toBe(false)
    expect(result.reason).toBe('fetch-failed')
    expect(fetchImpl).toHaveBeenCalledTimes(3)
  })

  it('после неудачи — кулдаун: комнату не долбим', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error('сеть отвалилась')
    })
    const first = await ensureSecret(NAME, {
      env: envWith(),
      fetchImpl: fetchImpl as unknown as typeof fetch,
      sleep: noSleep,
      now: () => 1_000,
    })
    expect(first.reason).toBe('fetch-failed')

    const second = await ensureSecret(NAME, {
      env: envWith(),
      fetchImpl: fetchImpl as unknown as typeof fetch,
      sleep: noSleep,
      now: () => 2_000,
    })
    expect(second.reason).toBe('cooldown')
    expect(fetchImpl).toHaveBeenCalledTimes(3)
  })

  it('после кулдауна комната снова спрашивается', async () => {
    const failing = vi.fn(async () => {
      throw new Error('сеть отвалилась')
    })
    await ensureSecret(NAME, {
      env: envWith(),
      fetchImpl: failing as unknown as typeof fetch,
      sleep: noSleep,
      now: () => 1_000,
    })
    const succeeding = vi.fn(async () => roomOk({ [NAME]: 'from-room' }))
    const env = envWith()
    const result = await ensureSecret(NAME, {
      env,
      fetchImpl: succeeding as unknown as typeof fetch,
      sleep: noSleep,
      now: () => 1_000 + 5 * 60_000 + 1,
    })
    expect(result.ok).toBe(true)
    expect(result.reason).toBe('pulled')
    expect(env[NAME]).toBe('from-room')
  })

  it('успех снимает кулдаун: следующий заход не ждёт', async () => {
    const fetchImpl = vi.fn(async () => roomOk({ [NAME]: 'from-room' }))
    await ensureSecret(NAME, {
      env: envWith(),
      fetchImpl: fetchImpl as unknown as typeof fetch,
      now: () => 1_000,
    })
    const second = await ensureSecret(NAME, {
      env: envWith(),
      fetchImpl: fetchImpl as unknown as typeof fetch,
      now: () => 2_000,
    })
    expect(second.reason).toBe('pulled')
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('чужие ключи из комнаты игнорируются и в окружение не попадают', async () => {
    const env = envWith()
    const fetchImpl = vi.fn(async () =>
      roomOk({ [NAME]: 'from-room', 'SOME_OTHER_SECRET': 'чужая' }),
    )
    const result = await ensureSecret(NAME, {
      env,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })
    expect(result.ignored).toEqual(['SOME_OTHER_SECRET'])
    expect(env['SOME_OTHER_SECRET']).toBeUndefined()
  })

  it('без токена и без адреса комнаты — отказ без похода в сеть', async () => {
    const fetchImpl = vi.fn()
    const noToken = await ensureSecret(NAME, {
      env: { SECRETS_VAULT_URL: VAULT },
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })
    expect(noToken.reason).toBe('no-token')

    const noUrl = await ensureSecret(NAME, {
      env: { SECRETS_TOKEN: 'token' },
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })
    expect(noUrl.reason).toBe('no-vault-url')
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})

// ── Освобождение соединения в ветках отказа (промт КАРМАНА #1479) ───────────
//
// ⚠️ ГДЕ БЫЛА ДЫРА. HTTP не отдаёт сокет обратно в пул keep-alive, пока тело
// ответа не прочитано, — то есть ветка отказа, вернувшаяся с непрочитанным
// телом, оставляла соединение **занятым**. В клиенте комнаты таких веток было
// две: 404 (grant не виден) и «не-ok» по прочему статусу.
//
// Замерено 07.12 (локальный сервер, 20 запросов, тело 200 КБ, счётчик
// TCP-соединений на сервере):
//   • было — 20 соединений (по одному на запрос), сокеты заняты;
//   • стало — соединения единицы, пул работает.
//
// Правило одно на проект — `lib/discardBody.ts`. Тот же класс уже починен в
// `lib/ingestImage.ts` (замер 02.12), но в клиенте комнаты — не был: правило
// жило приватно в приёмнике, а второй потребитель делал то же самое, только
// неправильно.

const servers: http.Server[] = []

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.close(() => resolve())
          // Простаивающие keep-alive держат `close()` — рвём их, иначе ждать
          // таймаута пула (лишние секунды на каждый кейс).
          server.closeAllConnections()
        }),
    ),
  )
})

/** Сервер, считающий TCP-соединения. */
const countingServer = async (
  handler: http.RequestListener,
): Promise<{ url: string; connections: () => number }> => {
  let connections = 0
  const server = http.createServer(handler)
  server.on('connection', () => {
    connections++
  })
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('порт не получен')
  return { url: `http://127.0.0.1:${address.port}/api/secrets`, connections: () => connections }
}

describe('освобождение соединения в клиенте комнаты', () => {
  it('отказ 404 не держит сокет — соединение переиспользуется', async () => {
    const { url, connections } = await countingServer((_req, res) => {
      res.writeHead(404, { 'content-type': 'application/json' })
      res.end('x'.repeat(200_000))
    })

    for (let i = 0; i < 20; i += 1) {
      // Кулдаун живёт в модуле (общий на процесс) — между заходами его снимаем.
      resetVaultCooldown()
      const result = await ensureSecret(NAME, { env: envWith({ SECRETS_VAULT_URL: url }) })
      expect(result.reason).toBe('not-in-room')
    }

    // Было 20 соединений (тело не прочитано — сокет занят). Теперь — пул.
    expect(connections()).toBeLessThanOrEqual(3)
  })

  it('отказ по прочему статусу — тоже не держит сокет', async () => {
    const { url, connections } = await countingServer((_req, res) => {
      res.writeHead(500, { 'content-type': 'application/json' })
      res.end('x'.repeat(200_000))
    })

    for (let i = 0; i < 10; i += 1) {
      resetVaultCooldown()
      const result = await ensureSecret(NAME, {
        env: envWith({ SECRETS_VAULT_URL: url }),
        sleep: noSleep,
      })
      expect(result.reason).toBe('fetch-failed')
    }

    // Было 30 соединений (10 заходов × 3 попытки, тело не прочитано). Теперь — пул.
    expect(connections()).toBeLessThanOrEqual(3)
  })
})
