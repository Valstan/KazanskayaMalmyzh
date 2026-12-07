// Адреса API-маршрутов — один источник, и сторож на него.
//
// ⚠️ ЗАЧЕМ (промт КАРМАНА #1448, замер 07.12). Адреса маршрутов были написаны
// руками в СЕМИ местах (перечень — в `lib/apiRoutes.ts`), и разъезд был
// МОЛЧАЛИВЫМ: переезд или переименование маршрута не ломал ни сборку, ни
// тесты — просто одно из семи мест оставалось со старым адресом.
//
// Хуже всего — два адреса уходят в ПИСЬМО живому человеку (`lib/notify.ts` →
// `buildConfirmEmail`): опечатка в адресе подтверждения ломает подписку молча
// (письмо приходит, ссылка в нём ведёт в никуда, и человек не понимает, что
// делать), а починка — вслепую: человек уже ушёл.
//
// ⚠️ СТОРОЖ ПРОВЕРЯЕТ ФАКТ, А НЕ ОДНО НАПИСАНИЕ (линза §3, стыки 28 и 31):
//
//   • адреса владельца и дерево `app/api` — одно и то же множество, В ОБЕ
//     стороны: и «маршрут завели, а адрес не взят», и «адрес есть, а
//     маршрута нет» (владелец не раздувается);
//   • вне владельца адрес маршрута руками не написан — обход ВСЕГО проекта
//     общим правилом (`lib/testSupport.ts` → `ruleOffenders`), а не по
//     рукописному списку файлов: список сторожей — это стык 34 линзы
//     («сторож по списку проверяет ровно то место, где копий и не было»);
//   • правило не переэкспортируется из другого модуля — второй путь импорта
//     (стык 35 линзы).
//
// ⚠️ ГРАНИЦА НАЗВАНА ЧЕСТНО. Правило ловит адрес маршрута САЙТА. Чужой адрес
// под него не подпадает — и это правильно: `/api/secrets` в
// `lib/auth/vault.ts` — это API хранилища секретов (КАРМАН), а не маршрут
// нашего сайта. Единственное исключение — `ESA_REDIRECT_URI`
// (`lib/auth/oidc.ts`): это ПОЛНЫЙ адрес, зарегистрированный в ЕСА как
// `redirect_uri`, и он намеренно не зависит от `SITE_URL`. Он сравнивается по
// СОДЕРЖИМОМУ литерала (то есть исключение не размножается на другие
// адреса в том же файле).
import { readdirSync } from 'node:fs'
import { dirname, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { API_ROUTES, esaLoginUrl } from './apiRoutes'
import { ESA_REDIRECT_URI } from './auth/oidc'
import { codeOf, reexportsRule, ruleOffenders, stringLiterals } from './testSupport'

const SRC_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OWNER = resolve(SRC_ROOT, 'lib/apiRoutes.ts')
const API_DIR = resolve(SRC_ROOT, 'app/api')

/** Файлы маршрутов — по дереву `app/api` (факт, а не список руками). */
const routeFilesOf = (dir: string): string[] => {
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = resolve(dir, entry.name)
    if (entry.isDirectory()) out.push(...routeFilesOf(full))
    else if (entry.name === 'route.ts') out.push(full)
  }
  return out
}

/** Адрес маршрута по его файлу: `app/api/notify/subscribe/route.ts` → `/api/notify/subscribe`. */
const routePathOf = (file: string): string =>
  `/api/${relative(API_DIR, dirname(file)).split(sep).join('/')}`

/** Адреса маршрутов сайта — по дереву `app/api`. */
const SITE_ROUTES = routeFilesOf(API_DIR).map(routePathOf).sort()

/** Адреса, написанные руками вне владельца, — по содержимому литерала. */
const handWrittenAddresses = (code: string): string[] =>
  stringLiterals(code).filter(
    (literal) =>
      literal !== ESA_REDIRECT_URI && SITE_ROUTES.some((route) => literal.includes(route)),
  )

describe('адреса API-маршрутов — в одном месте', () => {
  it('у владельца ровно те адреса, что есть маршруты сайта — в обе стороны', () => {
    // ⚠️ ДВЕ СТОРОНЫ ОДНОЙ ПРАВДЫ. Слева — что заведено в коде (`app/api/**`),
    // справа — что взял владелец. Расхождение в любую сторону — красный:
    // забытый адрес (маршрут есть, а потребитель пойдёт в никуда) и лишний
    // адрес (владелец обещает маршрут, которого нет).
    expect(Object.values(API_ROUTES).slice().sort()).toEqual(SITE_ROUTES)
  })

  it('адрес маршрута не написан руками вне lib/apiRoutes.ts', () => {
    const offenders = ruleOffenders(SRC_ROOT, (code) => handWrittenAddresses(code).length > 0, {
      allowed: [OWNER],
    }).map((file) => {
      const literals = handWrittenAddresses(codeOf(resolve(SRC_ROOT, file)))
      return `${file} → ${literals.join(', ')}`
    })
    expect(offenders).toEqual([])
  })

  it('правило адресов не переэкспортируется из другого модуля', () => {
    const offenders = ruleOffenders(
      SRC_ROOT,
      (code) => reexportsRule(code, { names: ['API_ROUTES', 'esaLoginUrl'], module: 'apiRoutes' }),
      { allowed: [OWNER] },
    )
    expect(offenders).toEqual([])
  })
})

// ⚠️ ПОБАЙТНАЯ СВЕРКА «СТАРОЕ vs НОВОЕ». Прежние места писали адреса руками:
// `/api/notify/subscribe` (форма), `/api/profile/facts` и `/api/profile/delete`
// (форма профиля), `/api/auth/esa/login?next=/profile` и `/api/auth/esa/logout`
// (страница профиля), `/api/notify/confirm?token=…` и
// `/api/notify/unsubscribe?token=…` (письмо). Формат вывода должен совпасть
// символ в символ — иначе это не «рефакторинг с тем же поведением», а смена
// адресов.
describe('адреса — символ в символ как прежде', () => {
  it('адреса маршрутов — те же строки, что были написаны руками', () => {
    expect(API_ROUTES.esaCallback).toBe('/api/auth/esa/callback')
    expect(API_ROUTES.esaLogin).toBe('/api/auth/esa/login')
    expect(API_ROUTES.esaLogout).toBe('/api/auth/esa/logout')
    expect(API_ROUTES.ingestPosts).toBe('/api/ingest/posts')
    expect(API_ROUTES.notifyConfirm).toBe('/api/notify/confirm')
    expect(API_ROUTES.notifySubscribe).toBe('/api/notify/subscribe')
    expect(API_ROUTES.notifyUnsubscribe).toBe('/api/notify/unsubscribe')
    expect(API_ROUTES.profileDelete).toBe('/api/profile/delete')
    expect(API_ROUTES.profileFacts).toBe('/api/profile/facts')
  })

  it('адрес входа с возвратом на страницу — та же строка, что была', () => {
    expect(esaLoginUrl('/profile')).toBe('/api/auth/esa/login?next=/profile')
  })
})
