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
