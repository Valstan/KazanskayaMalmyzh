import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { ESA_CLIENT_ID, ESA_ISSUER, ESA_REDIRECT_URI, esaConfig } from './oidc'
import { ESA_CLIENT_SECRET_LEGACY_NAME, ESA_CLIENT_SECRET_NAME } from './secretNames'

// Имя, под которым комната отдаёт значение, и имя, которое читает конфиг, —
// это ДВА разных имени в коде, и расхождение между ними молча убивало вход:
// `ensureSecret` наполнял `ESA_CLIENT_SECRET_KAZANSKAYA`, а конфиг читал
// `ESA_CLIENT_SECRET` → `esaConfig()` возвращал null → «auth=unavailable».
// Тест держит оба имени на виду (замерено 06.11 на проде).
//
// ⚠️ ИМЕНА — ИЗ ВЛАДЕЛЬЦА (`lib/auth/secretNames.ts`), а не свои литералы
// (промт КАРМАНА #1479). Раньше тест подставлял окружение литералами:
// переименование имени в бою оставляло тест зелёным (он проверял не то, что
// в бою), а разъезд «просят = разрешают = читают» ломал вход молча. Теперь
// тест берёт те же имена, что и рантайм, — и проверяет ровно их.

describe('esaConfig', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('читает секрет под именем, которым наполняет комната', () => {
    vi.stubEnv(ESA_CLIENT_SECRET_NAME, 'value-from-room')
    const cfg = esaConfig()
    expect(cfg).not.toBeNull()
    expect(cfg?.clientSecret).toBe('value-from-room')
    expect(cfg?.clientId).toBe(ESA_CLIENT_ID)
    expect(cfg?.issuer).toBe(ESA_ISSUER)
    expect(cfg?.redirectUri).toBe(ESA_REDIRECT_URI)
  })

  it('принимает и старое имя — оператор мог задать секрет руками', () => {
    vi.stubEnv(ESA_CLIENT_SECRET_LEGACY_NAME, 'value-from-env-file')
    expect(esaConfig()?.clientSecret).toBe('value-from-env-file')
  })

  it('имя из комнаты сильнее старого', () => {
    vi.stubEnv(ESA_CLIENT_SECRET_NAME, 'value-from-room')
    vi.stubEnv(ESA_CLIENT_SECRET_LEGACY_NAME, 'value-from-env-file')
    expect(esaConfig()?.clientSecret).toBe('value-from-room')
  })

  it('без секрета входа нет — fail-closed', () => {
    // Пустыми, а не «нет переменной»: на машине разработчика переменная может
    // быть задана, и тест обязан проверять контракт, а не окружение.
    vi.stubEnv(ESA_CLIENT_SECRET_NAME, '')
    vi.stubEnv(ESA_CLIENT_SECRET_LEGACY_NAME, '')
    expect(esaConfig()).toBeNull()
  })
})

// ── Origin ЕСА в CSP — один адрес, и он проверяется ──────────────────────────
//
// ⚠️ ЧТО ЗДЕСЯ ЛОВИМ (промт КАРМАНА #905). Origin ЕСА написан ДВАЖДЫ:
//
//   • `next.config.js` → `ESA_ORIGIN_PUNYCODE` (директива `form-action` в CSP);
//   • `lib/auth/oidc.ts` → `ESA_ISSUER` (адрес, с которым мы говорим о входе).
//
// `next.config.js` читается на этапе, где TypeScript ещё не собран, поэтому
// импортом он не берётся — и комментарий в нём прямо обещал, что расхождение
// «проверяется тестом». Теста не было: адрес разошёлся бы молча, и вход
// сломался бы без строчки в журнале — то есть ровно тот класс «ошибка, которую
// глотают молча», который проект уже чинил четыре раза.
//
// Проверка — на источнике конфига, а не на собранном заголовке: она должна
// краснеть ДО сборки и ДО выката.

const NEXT_CONFIG = resolve(dirname(fileURLToPath(import.meta.url)), '../../../next.config.js')

describe('origin ЕСА в CSP и в конфиге клиента — один адрес', () => {
  it('адрес в next.config.js совпадает с issuer клиента', () => {
    const text = readFileSync(NEXT_CONFIG, 'utf8')
    const origin = /ESA_ORIGIN_PUNYCODE\s*=\s*'([^']+)'/.exec(text)?.[1]
    expect(origin, 'origin ЕСА в next.config.js не найден').toBe(ESA_ISSUER)
  })

  it('origin в punycode и без хвостового слэша — как issuer', () => {
    const text = readFileSync(NEXT_CONFIG, 'utf8')
    const origin = /ESA_ORIGIN_PUNYCODE\s*=\s*'([^']+)'/.exec(text)?.[1] ?? ''
    expect(origin).not.toMatch(/[Ѐ-ӿ]/)
    expect(origin.endsWith('/')).toBe(false)
  })
})
