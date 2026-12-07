'use client'

import Link from 'next/link'
import React, { useState } from 'react'

import { API_ROUTES } from '../../../lib/apiRoutes'
import { NEXT_FEST_YEAR } from '../../../lib/site'
import { subscribeErrorMessage } from '../../../lib/notifyErrors'
import { HONEYPOT_FIELD } from '../../../lib/notifyHoneypot'

// Форма «позовите меня на дату 2027» (вскрытие 08.10): единственный механизм
// захвата на сайте. Сервер (POST /api/notify/subscribe) валидирует, троттлит
// и шлёт double opt-in; здесь только сбор адреса и честные статусы.
// Honeypot-поле человек не видит (CSS уводит за экран) — бот заполняет.
//
// ⚠️ Имя поля ловушки — из владельца (`lib/notifyHoneypot.ts`, промт КАРМАНА
// #1454): раньше оно было написано руками здесь (`name="company"` и ключ
// `company` в теле запроса) и отдельно на сервере, и разъезд был молчаливым —
// ловушка просто переставала ловить.
export function NotifyForm() {
  const [email, setEmail] = useState('')
  const [trap, setTrap] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'done' | { error: string }>('idle')

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (state === 'sending') return
    setState('sending')
    try {
      const res = await fetch(API_ROUTES.notifySubscribe, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, [HONEYPOT_FIELD]: trap }),
      })
      const data = (await res.json().catch(() => null)) as { ok?: true; error?: string } | null
      if (res.ok && data?.ok) {
        setState('done')
        setEmail('')
        return
      }
      setState({ error: subscribeErrorMessage(data?.error) })
    } catch {
      setState({ error: 'Не получилось отправить — проверьте соединение и попробуйте снова.' })
    }
  }

  if (state === 'done') {
    return (
      <p className="notify-form__status" role="status">
        Проверьте почту: отправили ссылку для подтверждения. Без него ничего не сохранится.
      </p>
    )
  }

  return (
    <form className="notify-form" onSubmit={submit}>
      <label className="notify-form__label" htmlFor="notify-email">
        Позвать меня на дату {NEXT_FEST_YEAR} года
      </label>
      <div className="notify-form__row">
        <input
          id="notify-email"
          name="email"
          type="email"
          required
          maxLength={254}
          autoComplete="email"
          placeholder="ваша@почта.ru"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          disabled={state === 'sending'}
        />
        <input
          className="notify-form__trap"
          name={HONEYPOT_FIELD}
          autoComplete="off"
          tabIndex={-1}
          aria-hidden="true"
          value={trap}
          onChange={(event) => setTrap(event.target.value)}
        />
        <button className="btn btn--gold" type="submit" disabled={state === 'sending'}>
          {state === 'sending' ? 'Отправляем…' : 'Позвать меня'}
        </button>
      </div>
      {typeof state === 'object' && (
        <p className="notify-form__status notify-form__status--error" role="alert">
          {state.error}
        </p>
      )}
      <p className="notify-form__note">
        Одно письмо, когда объявят дату. Отписка — ссылкой в письме.{' '}
        <Link href="/privacy">Как храним почту</Link>
      </p>
    </form>
  )
}
