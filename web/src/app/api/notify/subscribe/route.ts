import { getPayload, ValidationError, type Payload } from 'payload'
import { NextResponse } from 'next/server'

import config from '@payload-config'
import { isUniqueViolation } from '../../../../lib/dbErrors'
import {
  buildConfirmEmail,
  clientIp,
  hashToken,
  HONEYPOT_FIELD,
  mintToken,
  normalizeEmail,
  takeThrottleSlot,
  type ThrottleStore,
} from '../../../../lib/notify'
import { SITE_URL } from '../../../../lib/site'

// POST /api/notify/subscribe — «позовите меня на дату 2027» (вскрытие 08.10).
// Тело: { email, [company] }. `company` — honeypot: бот заполняет, человек нет.
//
// Модель: формат+honeypot+троттлинг на входе, double opt-in письмом, в БД —
// только хэш токена. Ответ всегда `{ok:true}` при принятии (включая повтор и
// honeypot) — оракула «есть ли адрес в списке» нет. `overrideAccess` здесь
// явный и осознанный: сервер уже проверил вход, коллекция `create: () => false`
// закрыта для всех остальных (аудит #015).
const slots: ThrottleStore = new Map()

/** Строка подписчика по адресу — одна, как и в остальном коде. */
const findSubscriber = async (
  payload: Payload,
  email: string,
): Promise<{ id: string | number; status?: string } | undefined> => {
  const found = await payload.find({
    collection: 'subscribers',
    where: { email: { equals: email } },
    limit: 1,
    overrideAccess: true,
  })
  return found.docs[0] as { id: string | number; status?: string } | undefined
}

export async function POST(request: Request): Promise<NextResponse> {
  let body: { email?: unknown; [key: string]: unknown }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'invalid-json' }, { status: 400 })
  }

  const email = normalizeEmail(body.email)
  if (!email) return NextResponse.json({ error: 'invalid-email' }, { status: 400 })

  // Бот в ловушке — отвечаем как успехом, письмо никому не уходит.
  if (typeof body[HONEYPOT_FIELD] === 'string' && body[HONEYPOT_FIELD] !== '') {
    return NextResponse.json({ ok: true })
  }

  const ip = clientIp(request.headers.get('x-forwarded-for'))
  if (!takeThrottleSlot(slots, ip, Date.now())) {
    return NextResponse.json({ error: 'too-many' }, { status: 429 })
  }

  const payload = await getPayload({ config })
  const token = mintToken()
  const tokenHash = hashToken(token)

  const row = await findSubscriber(payload, email)

  if (row?.status === 'confirmed') return NextResponse.json({ ok: true })

  let createdId: string | number | null = null
  try {
    if (row) {
      await payload.update({
        collection: 'subscribers',
        id: row.id,
        data: { tokenHash },
        overrideAccess: true,
      })
    } else {
      const created = await payload.create({
        collection: 'subscribers',
        data: { email, status: 'pending', tokenHash, source: 'site-form' },
        overrideAccess: true,
      })
      createdId = created.id
    }
  } catch (err) {
    // ⚠️ Гонка и отказ проверки поля приходят в Payload ОДНИМ КЛАССОМ
    // (`ValidationError`) и различаются только содержимым `data.errors`. Поэтому
    // уникальный индекс проверяем ПЕРВЫМ: раньше порядок был обратный, и гонка
    // (адрес уже есть) отвечала человеку «invalid-email» — то есть говорила,
    // что его адрес негодный, хотя он вполне годный. Ветка «гонка» в этом
    // маршруте была недостижимой.
    const unique = isUniqueViolation(err, 'subscribers')
    if (!unique && err instanceof ValidationError) {
      // Отказ проверки поля — это ввод посетителя, а не поломка сервера: отвечаем
      // 400, а не 500. Раньше такое исключение уходило наружу, и человек на
      // ровном месте видел «ошибка сервера» вместо ответа про адрес.
      console.error(`[notify/subscribe] адрес отвергнут проверкой поля: ${err.message}`)
      return NextResponse.json({ error: 'invalid-email' }, { status: 400 })
    }
    // Гонка (уникальный индекс) или отказ базы: если строка есть — работаем как
    // с повторной заявкой, поворачиваем токен. Если строки нет (отказ базы, а не
    // гонка) — отдаём исходную ошибку наружу, не прячем.
    const raced = await findSubscriber(payload, email).catch(() => undefined)
    if (!raced) throw err
    if (raced.status === 'confirmed') return NextResponse.json({ ok: true })
    await payload.update({
      collection: 'subscribers',
      id: raced.id,
      data: { tokenHash },
      overrideAccess: true,
    })
  }

  try {
    await payload.sendEmail({
      to: email,
      ...buildConfirmEmail(SITE_URL, token),
    })
  } catch {
    // Письмо не ушло — свежесозданную строку откатываем, чтобы не копить
    // неподтверждаемые заявки; прежнюю pending-строку оставляем (повтор
    // заявки повернёт токен заново).
    if (createdId !== null) {
      await payload.delete({ collection: 'subscribers', id: createdId, overrideAccess: true })
    }
    return NextResponse.json({ error: 'mail-failed' }, { status: 502 })
  }

  return NextResponse.json({ ok: true })
}
