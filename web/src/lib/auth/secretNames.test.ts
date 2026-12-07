// Имя секрета клиента ЕСА — ОДИН владелец, и сторож на него.
//
// ⚠️ ЗАЧЕМ (промт КАРМАНА #1479, замер 07.12). Имя секрета — это КОНТРАКТ сразу
// с тремя сторонами: комнатой КАРМАНа (она отдаёт значение под этим именем),
// allowlist'ом клиента комнаты (только эти имена можно тянуть) и конфигом
// клиента входа (`lib/auth/oidc.ts` — из этой переменной читают значение).
//
// Раньше имя было написано руками в ТРЁХ модулях рантайма:
//
//   • `lib/auth/env.ts`  — имя, которое ПРОСЯТ у комнаты;
//   • `lib/auth/vault.ts` — allowlist имён, которые комната может отдать;
//   • `lib/auth/oidc.ts`  — имя переменной, из которой ЧИТАЮТ значение;
//
// и ещё в ДВУХ тестах — своими литералами (`vault.test.ts`, `esaConfig.test.ts`),
// то есть пять копий одного контракта. Копия в тесте опаснее копии в рантайме:
// она проверяет не то, что в бою.
//
// ⚠️ РАЗЪЕЗД БЫЛ МОЛЧАЛИВЫМ. Ни сборка, ни тесты не краснеют. А происходит вот
// что:
//
//   • если `env.ts` просит имя, которого нет в allowlist'е, — `ensureSecret`
//     отвечает `not-accepted`, пишет предупреждение и НЕ приносит значение;
//   • если комната принесла значение под одним именем, а конфиг читает другое, —
//     `esaConfig()` возвращает `null`;
//
// и в обоих случаях вход через ЕСА не работает: `/api/auth/esa/login` уводит
// человека на `/profile?auth=unavailable` («Вход сейчас недоступен»). Сайт при
// этом цел, ошибки нет, тесты зелёные — а человек войти не может.
//
// ⚠️ СТОРОЖ ПРОВЕРЯЕТ ФАКТ, А НЕ ОДНО НАПИСАНИЕ (линза §3, стыки 28, 31, 34, 35):
//
//   • имя не пишется руками НИГДЕ, кроме владельца: обход ВСЕГО проекта общим
//     правилом (`lib/testSupport.ts` → `ruleOffenders`), ВКЛЮЧАЯ ТЕСТЫ — копии
//     жили именно в тестах;
//   • ловится ЛЮБОЕ написание: литералом, обращением к свойству
//     (`process.env.ESA_CLIENT_SECRET…`) и ТРЕТИЙ вариант имени;
//   • потребители берут владельца ПО ФАКТУ: файл, который упоминает имя
//     владельца, импортирует модуль-владелец (второй путь импорта запрещён);
//   • и главное — ФАКТ: «просят», «разрешают» и «читают» — одно и то же имя.
//     Это проверяется сквозным прогоном боевого пути `esaEnv`, а не сверкой
//     строк в коде.
//
// ⚠️ ГРАНИЦА НАЗВАНА ЧЕСТНО. Сторож ловит имя секрета клиента ЕСА. Bootstrap-
// конфиг клиента комнаты (`SECRETS_TOKEN`, `SECRETS_VAULT_URL`) — ДРУГОЙ
// контракт: он адресует саму комнату, а не приходит от неё, и живёт в одном
// модуле (`lib/auth/vault.ts`), поэтому в owner не выносится.
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { esaEnv } from './env'
import { ESA_CLIENT_SECRET_LEGACY_NAME, ESA_CLIENT_SECRET_NAME } from './secretNames'
import { resetVaultCooldown } from './vault'
import {
  codeOf,
  importsModule,
  reexportsRule,
  relPath,
  ruleOffenders,
  stringLiterals,
  withoutComments,
} from '../testSupport'

const WEB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const SRC_ROOT = resolve(WEB_ROOT, 'src')
const REPO_ROOT = resolve(WEB_ROOT, '..')

/** Владелец имён — ему можно писать факты руками. */
const OWNER = resolve(SRC_ROOT, 'lib/auth/secretNames.ts')

/**
 * Этот сторож — исключение из правила, и исключение НАЗВАНО (линза §3): он
 * держит «ожидаемые строки» контракта, чтобы закрепить его побайтно. Копия
 * контракта здесь безопасна: правило «другое имя — уже нарушение» рядом.
 */
const GUARD = resolve(SRC_ROOT, 'lib/auth/secretNames.test.ts')

/** Имя секрета — любой вариант от общего корня: третий тоже запрещён. */
const SECRET_NAME_PATTERN = /^ESA_CLIENT_SECRET[A-Z0-9_]*$/

/** Обращение к переменной по свойству: `process.env.ESA_CLIENT_SECRET…`. */
const ENV_PROPERTY_PATTERN = /\benv\s*\.\s*(ESA_CLIENT_SECRET[A-Z0-9_]*)/g

/** Упоминание имени владельца — как отдельное слово. */
const OWNER_NAME_USED = /\bESA_CLIENT_SECRET_(?:NAME|LEGACY_NAME)\b/

/** Имя, написанное руками литералом. */
const handwrittenNames = (text: string): string[] =>
  stringLiterals(text).filter((literal) => SECRET_NAME_PATTERN.test(literal))

/** Имя, написанное руками обращением к свойству окружения. */
const handwrittenEnvProperty = (text: string): string[] =>
  [...withoutComments(text).matchAll(ENV_PROPERTY_PATTERN)].map((match) => match[1] as string)

/**
 * Файлы, где контракт записан руками: пайплайн и пример env-файла юнита.
 *
 * ⚠️ ПЕРЕЧЕНЬ — ПО ФАКТУ, А НЕ СПИСКОМ РУКАМИ: это все файлы каталогов
 * `.github/workflows` и `deploy`. Список руками — стык 34 линзы: сторож по
 * списку проверяет ровно те места, где копий и не было.
 */
const contractFiles = (): string[] => {
  const out: string[] = []
  for (const dir of [resolve(REPO_ROOT, '.github/workflows'), resolve(REPO_ROOT, 'deploy')]) {
    for (const name of readdirSync(dir)) out.push(resolve(dir, name))
  }
  return out
}

/** Все написанные имена секрета в тексте — по корню, а не по точному значению. */
const nameTokens = (text: string): string[] =>
  [...text.matchAll(/ESA_CLIENT_SECRET[A-Z0-9_]*/g)].map((match) => match[0])

describe('имя секрета клиента ЕСА — один владелец', () => {
  it('имя секрета не написано руками вне владельца', () => {
    // ⚠️ ПО СОДЕРЖИМОМУ ЛИТЕРАЛА, а не по подстроке: копия имени, написанная
    // иначе (в двойных или обратных кавычках), прошла бы сторож молча.
    // Третий вариант имени (`ESA_CLIENT_SECRET_V2`) — тоже копия.
    const offenders = ruleOffenders(SRC_ROOT, (code) => handwrittenNames(code).length > 0, {
      allowed: [OWNER, GUARD],
      includeTests: true,
    }).map(
      (file) => `${file} → ${handwrittenNames(codeOf(resolve(SRC_ROOT, file))).join(', ')}`,
    )
    expect(offenders).toEqual([])
  })

  it('имя секрета не пишется обращением к переменной окружения', () => {
    // Литерала тут нет — а имя всё равно написано руками: `process.env.X`
    // обходит allowlist, и комната наполнит одно, а прочитают другое.
    const offenders = ruleOffenders(SRC_ROOT, (code) => handwrittenEnvProperty(code).length > 0, {
      allowed: [OWNER, GUARD],
      includeTests: true,
    })
    expect(offenders).toEqual([])
  })

  it('тот, кто упоминает имя владельца, берёт его у владельца', () => {
    // ⚠️ УЧАСТНИКИ — ПО ФАКТУ, А НЕ СПИСКОМ РУКАМИ: файл, который упоминает
    // имя владельца, обязан импортировать модуль-владелец. Иначе появился бы
    // второй путь импорта — и правка одного места оставила бы другие старыми.
    const offenders = ruleOffenders(
      SRC_ROOT,
      (code) => OWNER_NAME_USED.test(code) && !importsModule(code, 'secretNames'),
      { allowed: [OWNER], includeTests: true },
    )
    expect(offenders).toEqual([])
  })

  it('правило имён не переэкспортируется из другого модуля', () => {
    const offenders = ruleOffenders(
      SRC_ROOT,
      (code) =>
        reexportsRule(code, {
          names: ['ESA_CLIENT_SECRET_NAME', 'ESA_CLIENT_SECRET_LEGACY_NAME'],
          module: 'secretNames',
        }),
      { allowed: [OWNER], includeTests: true },
    )
    expect(offenders).toEqual([])
  })
})

// ── ФАКТ: «просят», «разрешают» и «читают» — одно и то же имя ───────────────
//
// ⚠️ ПОЧЕМУ ФАКТ, А НЕ СВЕРКА СТРОК (линза §3, стык 31). Сверка строк проверяет
// написание: «в `env.ts` есть такое-то имя». А ломается ФАКТ: комната приносит
// значение под одним именем, allowlist пропускает другое, конфиг читает третье —
// и вход не работает, хотя «строки совпадают» (каждая со своей копией).
//
// Сквозной прогон боевого пути (`esaEnv` → `ensureSecret` → `esaConfig`)
// проверяет ровно это: если хоть одна из трёх сторон назовёт другое имя, значение
// не дойдёт до конфига и проверка покраснеет.
describe('факт: комната наполняет то, что читает конфиг клиента', () => {
  const saved: Record<string, string | undefined> = {}

  beforeEach(() => {
    // Чистый лист: значение не должно прийти из окружения машины — иначе
    // проверка сказала бы «всё на месте», ни разу не спросив комнату.
    for (const name of [ESA_CLIENT_SECRET_NAME, ESA_CLIENT_SECRET_LEGACY_NAME]) {
      saved[name] = process.env[name]
      delete process.env[name]
    }
    resetVaultCooldown()
  })

  afterEach(() => {
    for (const name of [ESA_CLIENT_SECRET_NAME, ESA_CLIENT_SECRET_LEGACY_NAME]) {
      const value = saved[name]
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    resetVaultCooldown()
  })

  it('значение из комнаты доходит до конфига под тем же именем', async () => {
    vi.stubEnv('SECRETS_TOKEN', 'token')
    vi.stubEnv('SECRETS_VAULT_URL', 'https://vault.example/api/secrets')
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ secrets: { [ESA_CLIENT_SECRET_NAME]: 'value-from-room' } }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
      ),
    )

    const cfg = await esaEnv()
    expect(cfg?.clientSecret).toBe('value-from-room')
    expect(process.env[ESA_CLIENT_SECRET_NAME]).toBe('value-from-room')
  })
})

// ⚠️ КОНТРАКТ С КОМНАТОЙ И ПАЙПЛАЙНОМ. Имя секрета — не только наше внутреннее
// дело: это ключ в комнате КАРМАНа (`?key=…`) и имя переменной в env-файле
// юнита. Третье имя в пайплайне — это ключ, которого в комнате нет: выкат
// отработает «успешно», а секрет в env-файл не попадёт. И вход станет «молча
// недоступным» — снова без единой ошибки в журнале.
describe('пайплайн и env-файл юнита — те же два имени', () => {
  it('третьего имени в пайплайне нет', () => {
    const offenders: string[] = []
    for (const file of contractFiles()) {
      const text = readFileSync(file, 'utf8')
      for (const token of nameTokens(text)) {
        if (token !== ESA_CLIENT_SECRET_NAME && token !== ESA_CLIENT_SECRET_LEGACY_NAME) {
          offenders.push(`${relPath(file, REPO_ROOT)}: ${token}`)
        }
      }
    }
    expect(offenders).toEqual([])
  })

  it('ключ комнаты в пайплайне — под именем владельца', () => {
    // Позитивная проверка: шаг выката не должен молча перестать читать секрет.
    const mentioned = contractFiles().some((file) =>
      readFileSync(file, 'utf8').includes(ESA_CLIENT_SECRET_NAME),
    )
    expect(mentioned).toBe(true)
  })

  it('env-файл юнита наполняется под старым именем', () => {
    // Старое имя — отдельное слово, а не хвост нового: `ESA_CLIENT_SECRET`
    // внутри `ESA_CLIENT_SECRET_KAZANSKAYA` не считается.
    const mentioned = contractFiles().some((file) =>
      /(?<![A-Z0-9_])ESA_CLIENT_SECRET(?![A-Z0-9_])/.test(readFileSync(file, 'utf8')),
    )
    expect(mentioned).toBe(true)
  })
})

// ⚠️ ТАБЛИЦА ПРИМЕРОВ (линза §3, стык 28). Что считается копией имени — и что
// копией НЕ считается. Без такой таблицы правило «знает одну форму» и молча
// пропускает вторую.
describe('таблица примеров: что считается копией имени', () => {
  it.each([
    ["'ESA_CLIENT_SECRET_KAZANSKAYA'", true],
    ['"ESA_CLIENT_SECRET"', true],
    ['`ESA_CLIENT_SECRET_KAZANSKAYA`', true],
    ["'ESA_CLIENT_SECRET_V2'", true],
    ["'SOME_OTHER_SECRET'", false],
    ["'ESA_CLIENT_ID'", false],
    ["// 'ESA_CLIENT_SECRET_KAZANSKAYA'", false],
  ])('литерал %s → копия имени: %s', (snippet, expected) => {
    expect(handwrittenNames(snippet).length > 0).toBe(expected)
  })

  it.each([
    ['process.env.ESA_CLIENT_SECRET', true],
    ['process.env.ESA_CLIENT_SECRET_KAZANSKAYA', true],
    ['process.env.ESA_CLIENT_SECRET_V2', true],
    ['process.env[ESA_CLIENT_SECRET_NAME]', false],
    ['process.env.ESA_CLIENT_ID', false],
    ['// process.env.ESA_CLIENT_SECRET', false],
  ])('обращение %s → копия имени: %s', (snippet, expected) => {
    expect(handwrittenEnvProperty(snippet).length > 0).toBe(expected)
  })
})

// ⚠️ ПОБАЙТНАЯ СВЕРКА «СТАРОЕ vs НОВОЕ». Имя секрета — контракт с комнатой и с
// env-файлом юнита: смена строки меняет контракт, а это не «рефакторинг с тем же
// поведением».
describe('контракт имён закреплён', () => {
  it('имя, под которым комната отдаёт секрет, — та же строка, что была', () => {
    expect(ESA_CLIENT_SECRET_NAME).toBe('ESA_CLIENT_SECRET_KAZANSKAYA')
  })

  it('старое имя переменной — та же строка, что была', () => {
    expect(ESA_CLIENT_SECRET_LEGACY_NAME).toBe('ESA_CLIENT_SECRET')
  })
})
