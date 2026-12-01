import { getPayload } from 'payload'

import config from '@payload-config'
import { clientIp, hashToken, notifyPage, takeThrottleSlot, type ThrottleStore } from '../../../../lib/notify'

// GET /api/notify/unsubscribe?token=… — удаление заявки (ссылка из письма).
// Нашли по хэшу — удалили; не нашли — та же страница без подробностей.
// Разметка страницы — одна на оба роута письма (`lib/notify.ts`).
const slots: ThrottleStore = new Map()

export async function GET(request: Request): Promise<Response> {
  const ip = clientIp(request.headers.get('x-forwarded-for'))
  if (!takeThrottleSlot(slots, ip, Date.now(), 30)) {
    return notifyPage('Слишком много попыток', 'Подождите час и попробуйте снова.')
  }

  const token = new URL(request.url).searchParams.get('token') ?? ''
  if (/^[0-9a-f]{64}$/.test(token)) {
    const payload = await getPayload({ config })
    const found = await payload.find({
      collection: 'subscribers',
      where: { tokenHash: { equals: hashToken(token) } },
      limit: 1,
      overrideAccess: true,
    })
    const row = found.docs[0] as { id: string | number } | undefined
    if (row) {
      await payload.delete({ collection: 'subscribers', id: row.id, overrideAccess: true })
    }
  }
  return notifyPage(
    'Адрес удалён из списка',
    'Этой почты больше нет в списке «позвать на дату». Если передумаете — форма на главной странице.',
  )
}
