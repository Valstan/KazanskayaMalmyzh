import { describe, expect, it } from 'vitest'

import {
  SESSION_COOKIE,
  SESSION_MAX_AGE_S,
  TX_COOKIE,
  openSession,
  publicProfile,
  readSessionCookie,
  readSessionFromRequest,
  sealSession,
  sessionFromClaims,
} from './session'

// Сессия жителя — подписанная cookie. Проверяем ровно те места, где сессия
// может тихо испортиться: подделка, истечение, отсутствие cookie и разные
// формы заголовка (Payload, Next, сырой запрос).

const SECRET = 'payload-secret-for-tests'
const nowS = 1_800_000_000

const claims = { sub: 'esa-user-123', email: 'a@b.c', emailVerified: true, name: 'Иван' }

describe('подпись и срок', () => {
  it('сессия открывается тем же секретом', () => {
    const sealed = sealSession(sessionFromClaims(claims, nowS), SECRET)
    const opened = openSession(sealed, SECRET, nowS)
    expect(opened?.sub).toBe('esa-user-123')
    expect(opened?.email).toBe('a@b.c')
    expect(opened?.name).toBe('Иван')
  })

  it('чужим секретом не открывается', () => {
    const sealed = sealSession(sessionFromClaims(claims, nowS), SECRET)
    expect(openSession(sealed, 'wrong', nowS)).toBeNull()
  })

  it('истёкшая сессия не открывается', () => {
    const sealed = sealSession(sessionFromClaims(claims, nowS), SECRET)
    expect(openSession(sealed, SECRET, nowS + SESSION_MAX_AGE_S + 1)).toBeNull()
  })

  it('подделка счёта exp не проходит: срок подписан', () => {
    const sealed = sealSession({ ...sessionFromClaims(claims, nowS), exp: nowS + 9999 }, SECRET)
    expect(openSession(sealed, SECRET, nowS + SESSION_MAX_AGE_S + 1)).toBeNull()
  })

  it('без cookie — это «не вошёл», а не ошибка', () => {
    expect(openSession(undefined, SECRET, nowS)).toBeNull()
    expect(openSession('', SECRET, nowS)).toBeNull()
  })

  it('не-строка вместо cookie — тоже «не вошёл», а не падение', () => {
    // Форма Next 15+ — объект {name, value}. Если он дойдёт до open() как есть,
    // будет TypeError (замерено 06.11 на проде).
    expect(openSession({ name: SESSION_COOKIE, value: 'x' } as never, SECRET, nowS)).toBeNull()
  })
})

describe('чтение сессии из запроса', () => {
  const sealed = sealSession(sessionFromClaims(claims, nowS), SECRET)

  it('находит cookie в заголовке', () => {
    const req = {
      headers: { get: (name: string) => (name === 'cookie' ? `other=1; ${SESSION_COOKIE}=${sealed}` : null) },
    }
    process.env.PAYLOAD_SECRET = SECRET
    expect(readSessionFromRequest(req)?.sub).toBe('esa-user-123')
  })

  it('находит cookie, когда её уже разобрал Next', () => {
    process.env.PAYLOAD_SECRET = SECRET
    const jar = { get: (name: string) => (name === SESSION_COOKIE ? sealed : undefined) }
    expect(readSessionFromRequest({ headers: {}, cookies: jar })?.sub).toBe('esa-user-123')
  })

  // ⚠️ ФОРМА NEXT 15+ (проверено на установленном next 16.4.5: `req.cookies.get()`
  // возвращает ОБЪЕКТ `{ name, value }`, а не строку). Пока здесь ждали строку,
  // сохранение факта на проде падало 500-кой: `TypeError: e.lastIndexOf is not
  // a function` (замерено 06.11), а тесты были зелёными — заглушка отдавала
  // строку и проверяла не то, что отдаёт настоящий Next.
  it('находит cookie в форме Next 15+ — объект {name, value}', () => {
    process.env.PAYLOAD_SECRET = SECRET
    const jar = { get: (name: string) => (name === SESSION_COOKIE ? { name, value: sealed } : undefined) }
    expect(readSessionFromRequest({ headers: {}, cookies: jar })?.sub).toBe('esa-user-123')
  })

  it('форма Next 15+ без cookie — это «не вошёл», а не ошибка', () => {
    process.env.PAYLOAD_SECRET = SECRET
    const jar = { get: () => undefined }
    expect(readSessionFromRequest({ headers: {}, cookies: jar })).toBeNull()
  })

  it('plain-объект с полем value тоже читается', () => {
    process.env.PAYLOAD_SECRET = SECRET
    const jar = { [SESSION_COOKIE]: { name: SESSION_COOKIE, value: sealed } }
    expect(readSessionFromRequest({ headers: {}, cookies: jar })?.sub).toBe('esa-user-123')
  })

  it('находит cookie, когда лежит plain-объектом (Payload)', () => {
    process.env.PAYLOAD_SECRET = SECRET
    expect(readSessionFromRequest({ headers: {}, cookies: { [SESSION_COOKIE]: sealed } })?.sub).toBe(
      'esa-user-123',
    )
  })

  it('пусто без cookie', () => {
    process.env.PAYLOAD_SECRET = SECRET
    expect(readSessionFromRequest({ headers: { get: () => null } })).toBeNull()
    expect(readSessionFromRequest({ headers: {}, cookies: {} })).toBeNull()
  })
})

describe('чтение cookie сессии', () => {
  // Формы значения разбираются в одном месте (`readSessionCookie`), а не в
  // каждом вызывающем: Next 15+ отдаёт объект `{ name, value }`, Payload —
  // строку, и из-за расхождения форм значение однажды ушло в open() объектом
  // (500 на проде, замерено 06.11).
  it('берёт значение и из строки, и из объекта Next 15+', () => {
    expect(readSessionCookie(() => 'значение')).toBe('значение')
    expect(readSessionCookie(() => ({ name: SESSION_COOKIE, value: 'значение' }))).toBe('значение')
  })

  it('cookie нет или форма незнакома — это «нет значения», а не падение', () => {
    expect(readSessionCookie(() => undefined)).toBeUndefined()
    expect(readSessionCookie(() => ({ name: SESSION_COOKIE }))).toBeUndefined()
    expect(readSessionCookie(() => 42)).toBeUndefined()
  })
})

describe('имена cookie', () => {  it('обе с префиксом __Host- (подброс с поддомена невозможен, #285)', () => {
    expect(SESSION_COOKIE.startsWith('__Host-')).toBe(true)
    expect(TX_COOKIE.startsWith('__Host-')).toBe(true)
  })
})

describe('публичный профиль', () => {
  it('не отдаёт наружу sub и exp', () => {
    const s = sessionFromClaims(claims, nowS)
    const pub = publicProfile(s)
    expect(Object.keys(pub).sort()).toEqual(['email', 'name'])
    expect(JSON.stringify(pub)).not.toContain('esa-user-123')
  })

  it('без имени показывает что-то человеческое', () => {
    const s = sessionFromClaims({ ...claims, name: null }, nowS)
    expect(publicProfile(s).name).toBe('a')
  })
})
