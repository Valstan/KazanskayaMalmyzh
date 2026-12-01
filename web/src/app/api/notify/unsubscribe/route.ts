import { getPayload } from 'payload'

import config from '@payload-config'
import {
  findSubscriberByToken,
  isTokenFormat,
  notifyPage,
  throttleGuard,
  type ThrottleStore,
} from '../../../../lib/notify'

// GET /api/notify/unsubscribe?token=… — удаление заявки (ссылка из письма).
// Нашли по хэшу — удалили; не нашли — та же страница без подробностей.
// Разметка страницы, троттлинг и поиск по токену — одни на оба роута письма
// (`lib/notify.ts`).
const slots: ThrottleStore = new Map()

export async function GET(request: Request): Promise<Response> {
  const blocked = throttleGuard(slots, request.headers.get('x-forwarded-for'), Date.now())
  if (blocked) return blocked

  const token = new URL(request.url).searchParams.get('token') ?? ''
  if (isTokenFormat(token)) {
    const payload = await getPayload({ config })
    const row = await findSubscriberByToken(payload, token)
    if (row) {
      await payload.delete({ collection: 'subscribers', id: row.id, overrideAccess: true })
    }
  }
  return notifyPage(
    'Адрес удалён из списка',
    'Этой почты больше нет в списке «позвать на дату». Если передумаете — форма на главной странице.',
  )
}
