import { getPayload } from 'payload'

import config from '@payload-config'
import { SUBSCRIBER_STATUS_FIELD } from '../../../../fields/subscribers'
import {
  findSubscriberByToken,
  isTokenFormat,
  notifyPage,
  throttleGuard,
  type ThrottleStore,
} from '../../../../lib/notify'
import { NEXT_FEST_YEAR } from '../../../../lib/site'
import { SUBSCRIBER_STATUS_CONFIRMED } from '../../../../lib/subscriberStatus'

// GET /api/notify/confirm?token=… — подтверждение заявки (2-й шаг double opt-in).
// Токен сверяем по хэшу; после успеха строка остаётся (тот же токен — для отписки).
// Страницы успеха и отказа неразличимы по смыслу «вас нет в списке»: оракула нет.
// Разметка страницы — одна на оба роута письма (`lib/notify.ts`), там же троттлинг
// и поиск подписчика по токену.
const slots: ThrottleStore = new Map()

export async function GET(request: Request): Promise<Response> {
  const blocked = throttleGuard(slots, request.headers.get('x-forwarded-for'), Date.now())
  if (blocked) return blocked

  const token = new URL(request.url).searchParams.get('token') ?? ''
  if (!isTokenFormat(token)) {
    return notifyPage('Ссылка недействительна', 'Похоже, ссылка повреждена. Оставьте почту заново на главной странице.')
  }

  const payload = await getPayload({ config })
  const row = await findSubscriberByToken(payload, token)
  if (!row) {
    return notifyPage('Ссылка недействительна', 'Похоже, ссылка повреждена или уже использована. Оставьте почту заново на главной странице.')
  }

  if (row.status !== SUBSCRIBER_STATUS_CONFIRMED) {
    await payload.update({
      collection: 'subscribers',
      id: row.id,
      // Имя поля — из общего места (`fields/subscribers.ts`): раньше оно было
      // написано руками и в объявлении коллекции, и здесь, и в маршруте
      // подписки. Поле не `required`, то есть разъезд был МОЛЧАЛИВЫМ:
      // подтверждение тихо не срабатывало бы (промт КАРМАНА #1232).
      data: { [SUBSCRIBER_STATUS_FIELD]: SUBSCRIBER_STATUS_CONFIRMED },
      overrideAccess: true,
    })
  }
  return notifyPage(
    'Готово: позовём вас на ярмарку',
    `Когда объявят дату Ярмарки Казанской ${NEXT_FEST_YEAR} года, пришлём одно письмо. Отписаться можно в любой момент — ссылка для отписки есть в письме.`,
  )
}
