import { getPayload } from 'payload'

import config from '@payload-config'
import { clientIp, hashToken, notifyPage, takeThrottleSlot, type ThrottleStore } from '../../../../lib/notify'

// GET /api/notify/confirm?token=… — подтверждение заявки (2-й шаг double opt-in).
// Токен сверяем по хэшу; после успеха строка остаётся (тот же токен — для отписки).
// Страницы успеха и отказа неразличимы по смыслу «вас нет в списке»: оракула нет.
// Разметка страницы — одна на оба роута письма (`lib/notify.ts`).
const slots: ThrottleStore = new Map()

export async function GET(request: Request): Promise<Response> {
  const ip = clientIp(request.headers.get('x-forwarded-for'))
  if (!takeThrottleSlot(slots, ip, Date.now(), 30)) {
    return notifyPage('Слишком много попыток', 'Подождите час и попробуйте снова.')
  }

  const token = new URL(request.url).searchParams.get('token') ?? ''
  if (!/^[0-9a-f]{64}$/.test(token)) {
    return notifyPage('Ссылка недействительна', 'Похоже, ссылка повреждена. Оставьте почту заново на главной странице.')
  }

  const payload = await getPayload({ config })
  const found = await payload.find({
    collection: 'subscribers',
    where: { tokenHash: { equals: hashToken(token) } },
    limit: 1,
    overrideAccess: true,
  })
  const row = found.docs[0] as { id: string | number; status?: string } | undefined
  if (!row) {
    return notifyPage('Ссылка недействительна', 'Похоже, ссылка повреждена или уже использована. Оставьте почту заново на главной странице.')
  }

  if (row.status !== 'confirmed') {
    await payload.update({
      collection: 'subscribers',
      id: row.id,
      data: { status: 'confirmed' },
      overrideAccess: true,
    })
  }
  return notifyPage(
    'Готово: позовём вас на ярмарку',
    'Когда объявят дату Ярмарки Казанской 2027 года, пришлём одно письмо. Отписаться можно в любой момент — ссылка для отписки есть в письме.',
  )
}
