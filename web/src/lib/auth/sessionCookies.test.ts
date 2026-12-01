import { describe, expect, it } from 'vitest'

import { NextResponse } from 'next/server'

import { clearAuthCookie, SESSION_COOKIE, SESSION_COOKIE_ATTRS, TX_COOKIE } from './session'

// Гашение cookie — ровно то место, где ошибка невидима: ответ уходит 302, и
// страница выглядит как обычно. Проверяем то, что уходит в браузер, а не
// «вызвали set».
//
// ⚠️ Ключевой факт (замер 01.12, next 16.4.5): cookie с префиксом `__Host-`
// браузер принимает только при `Secure`, `Path=/` и без `Domain`
// (RFC 6265bis §5.3) — иначе он обязан проигнорировать весь заголовок.
// `res.cookies.delete()` такого заголовка НЕ выдаёт, то есть не гасит ничего.

const headerOf = (res: Response): string => res.headers.getSetCookie().join('; ')

describe('гашение cookie', () => {
  it('в ответе cookie гасится теми же атрибутами, что и ставилась', () => {
    const res = NextResponse.json({ ok: true })
    clearAuthCookie(res, TX_COOKIE)
    const header = headerOf(res)
    expect(header).toContain(`${TX_COOKIE}=`)
    expect(header).toContain('Max-Age=0')
    expect(header).toContain('Secure')
    expect(header).toContain('Path=/')
    expect(header).toContain('HttpOnly')
    expect(header).toContain('SameSite=lax')
    // `Domain` префиксу `__Host-` запрещает — его быть не должно.
    expect(header).not.toContain('Domain=')
  })

  it('контроль: cookies.delete() для cookie с __Host- НЕ даёт Secure — то есть не гасит', () => {
    // Отрицательный контроль: без него тест выше ничего не доказывает —
    // он проходил бы и при прежнем коде.
    const res = NextResponse.json({ ok: true })
    res.cookies.delete(TX_COOKIE)
    const header = headerOf(res)
    expect(header).toContain(`${TX_COOKIE}=`)
    expect(header).not.toContain('Secure')
  })

  it('гасится и сессионная cookie — тем же набором', () => {
    const res = NextResponse.redirect('https://example.com/', 302)
    clearAuthCookie(res, SESSION_COOKIE)
    const header = headerOf(res)
    expect(header).toContain(`${SESSION_COOKIE}=`)
    expect(header).toContain('Max-Age=0')
    expect(header).toContain('Secure')
    expect(header).not.toContain('Domain=')
  })

  it('набор атрибутов один на обе cookie', () => {
    expect(SESSION_COOKIE.startsWith('__Host-')).toBe(true)
    expect(TX_COOKIE.startsWith('__Host-')).toBe(true)
    expect(SESSION_COOKIE_ATTRS.secure).toBe(true)
    expect(SESSION_COOKIE_ATTRS.path).toBe('/')
  })
})
