import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { HONEYPOT_FIELD } from '../../../lib/notifyHoneypot'

import { NotifyForm } from './NotifyForm'

// Форма «позвать на дату» — ловушка для ботов на месте, а её имя прежнее.
//
// ⚠️ ЧТО ЗДЕСЯ ЛОВИМ (промт КАРМАНА #1454, замер 07.12). Имя поля ловушки
// было написано руками в разметке (`name="company"`) и в теле запроса
// (`company: trap`), тогда как сервер читал своё имя. Переименование на
// сервере не ломало ни сборку, ни тесты — ловушка просто переставала ловить.
//
// Теперь имя берётся из владельца (`lib/notifyHoneypot.ts`) — и разметка формы
// обязана остаться прежней: `name="company"` в DOM, чтобы и браузер, и бот
// видели то же поле, что читает сервер.
//
// Рендер серверный — тот же приём, что в `PostDate.test.ts` и
// `ProfileFacts.test.ts`.

const render = (element: React.ReactElement): string => renderToStaticMarkup(element)

describe('форма подписки: ловушка для ботов на месте', () => {
  it('поле-ловушка в разметке прежнее — имя из владельца', () => {
    const html = render(React.createElement(NotifyForm))
    expect(html).toContain('notify-form__trap')
    expect(html).toContain(`name="${HONEYPOT_FIELD}"`)
  })

  it('имя ловушки в форме — то же, что читает сервер', () => {
    expect(HONEYPOT_FIELD).toBe('company')
  })
})
