import { getPayload, ValidationError } from 'payload'
import { NextResponse } from 'next/server'

import config from '@payload-config'
import {
  SUBSCRIBER_SOURCE_FIELD,
  SUBSCRIBER_STATUS_FIELD,
  SUBSCRIBER_TOKEN_HASH_FIELD,
} from '../../../../fields/subscribers'
import { isUniqueViolation } from '../../../../lib/dbErrors'
import { errorReason } from '../../../../lib/errors'
import { readJsonBody } from '../../../../lib/jsonBody'
import {
  SUBSCRIBE_ERROR_INVALID_EMAIL,
  SUBSCRIBE_ERROR_INVALID_JSON,
  SUBSCRIBE_ERROR_MAIL_FAILED,
  SUBSCRIBE_ERROR_TOO_MANY,
} from '../../../../lib/notifyErrors'
import {
  buildConfirmEmail,
  clientIp,
  findSubscriberByEmail,
  hashToken,
  mintToken,
  normalizeEmail,
  rollbackSubscriberAfterMailFailure,
  SUBSCRIBER_SOURCE_SITE_FORM,
  takeThrottleSlot,
  type ThrottleStore,
} from '../../../../lib/notify'
import { HONEYPOT_FIELD, isHoneypotFilled } from '../../../../lib/notifyHoneypot'
import { SITE_URL } from '../../../../lib/site'
import {
  SUBSCRIBER_STATUS_CONFIRMED,
  SUBSCRIBER_STATUS_PENDING,
} from '../../../../lib/subscriberStatus'

// POST /api/notify/subscribe — «позовите меня на дату 2027» (вскрытие 08.10).
// Тело: { email, [company] }. `company` — honeypot: бот заполняет, человек нет.
//
// ⚠️ Имя поля ловушки и условие её срабатывания — из владельца
// (`lib/notifyHoneypot.ts`, промт КАРМАНА #1454): раньше имя было написано
// руками и здесь, и в форме, и разъезд был молчаливым — ловушка просто
// переставала ловить.
//
// Модель: формат+honeypot+троттлинг на входе, double opt-in письмом, в БД —
// только хэш токена. Ответ всегда `{ok:true}` при принятии (включая повтор и
// honeypot) — оракула «есть ли адрес в списке» нет. `overrideAccess` здесь
// явный и осознанный: сервер уже проверил вход, коллекция `create: () => false`
// закрыта для всех остальных (аудит #015).
const slots: ThrottleStore = new Map()

export async function POST(request: Request): Promise<NextResponse> {
  // Тело — объект. `null` разбирается в JSON без ошибки, но обращение к полю
  // тела упало бы TypeError'ом (500 вместо 400) — см. `lib/jsonBody.ts`.
  const parsed = await readJsonBody<{ email?: unknown; [key: string]: unknown }>(request)
  if (!parsed.ok) {
    return NextResponse.json({ error: SUBSCRIBE_ERROR_INVALID_JSON }, { status: 400 })
  }
  const body = parsed.body

  const email = normalizeEmail(body.email)
  if (!email) {
    return NextResponse.json({ error: SUBSCRIBE_ERROR_INVALID_EMAIL }, { status: 400 })
  }

  // Бот в ловушке — отвечаем как успехом, письмо никому не уходит.
  //
  // ⚠️ УСЛОВИЕ — ИЗ ВЛАДЕЛЬЦА (`lib/notifyHoneypot.ts` → `isHoneypotFilled`,
  // промт КАРМАНА #1454, замер 07.12). Раньше здесь стояло
  // `typeof body[HONEYPOT_FIELD] === 'string' && body[HONEYPOT_FIELD] !== ''` —
  // то есть ловушка срабатывала ТОЛЬКО на непустую строку. Бот шлёт JSON сам и
  // не обязан присылать строку: `company: 123` (или `true`, или объект, или
  // массив) проходил ловушку НАСКВОЗЬ — строка подписчика создавалась, письмо
  // уходило, троттлинг тратил слот. То есть ловушка молча пропускала ровно
  // тот случай, ради которого существует, а `typeof` был сужением типов
  // TypeScript, а не замыслом.
  //
  // Порядок проверок прежний: адрес — первым (бот с мусорным адресом и
  // ловушкой получает тот же 400, что и человек с опечаткой), ловушка — перед
  // троттлингом и записью в базу.
  if (isHoneypotFilled(body[HONEYPOT_FIELD])) {
    return NextResponse.json({ ok: true })
  }

  const ip = clientIp(request.headers.get('x-forwarded-for'))
  if (!takeThrottleSlot(slots, ip, Date.now())) {
    return NextResponse.json({ error: SUBSCRIBE_ERROR_TOO_MANY }, { status: 429 })
  }

  const payload = await getPayload({ config })
  const token = mintToken()
  const tokenHash = hashToken(token)

  const row = await findSubscriberByEmail(payload, email)

  if (row?.status === SUBSCRIBER_STATUS_CONFIRMED) return NextResponse.json({ ok: true })

  let createdId: string | number | null = null
  // Строка, у которой мы повернули токен, и ТОТ токен, который был до нас.
  // Нужно для отката: см. ветку `mail-failed` ниже.
  let rotatedId: string | number | null = null
  let previousTokenHash: string | null = null
  try {
    if (row) {
      await payload.update({
        collection: 'subscribers',
        id: row.id,
        data: { [SUBSCRIBER_TOKEN_HASH_FIELD]: tokenHash },
        overrideAccess: true,
      })
      rotatedId = row.id
      previousTokenHash = row[SUBSCRIBER_TOKEN_HASH_FIELD] ?? null
    } else {
      const created = await payload.create({
        collection: 'subscribers',
        data: {
          email,
          // Имена полей — из общего места (`fields/subscribers.ts`), значения
          // статуса и места формы — из своих владельцев (`lib/subscriberStatus.ts`,
          // `lib/notify.ts` → `SUBSCRIBER_SOURCE_SITE_FORM`).
          [SUBSCRIBER_STATUS_FIELD]: SUBSCRIBER_STATUS_PENDING,
          [SUBSCRIBER_TOKEN_HASH_FIELD]: tokenHash,
          [SUBSCRIBER_SOURCE_FIELD]: SUBSCRIBER_SOURCE_SITE_FORM,
        },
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
      return NextResponse.json({ error: SUBSCRIBE_ERROR_INVALID_EMAIL }, { status: 400 })
    }
    // Гонка (уникальный индекс) или отказ базы: если строка есть — работаем как
    // с повторной заявкой, поворачиваем токен. Если строки нет (отказ базы, а не
    // гонка) — отдаём исходную ошибку наружу, не прячем.
    const raced = await findSubscriberByEmail(payload, email).catch(() => undefined)
    if (!raced) throw err
    if (raced.status === SUBSCRIBER_STATUS_CONFIRMED) return NextResponse.json({ ok: true })
    await payload.update({
      collection: 'subscribers',
      id: raced.id,
      data: { [SUBSCRIBER_TOKEN_HASH_FIELD]: tokenHash },
      overrideAccess: true,
    })
    rotatedId = raced.id
    previousTokenHash = raced[SUBSCRIBER_TOKEN_HASH_FIELD] ?? null
  }

  try {
    await payload.sendEmail({
      to: email,
      ...buildConfirmEmail(SITE_URL, token),
    })
  } catch (error) {
    // Письмо не ушло.
    //
    // ⚠️ ПОЧЕМУ ТЕПЕРЬ ПРИЧИНА В ЖУРНАЛЕ (замер 01.12, промт КАРМАНА #524).
    // Раньше здесь стоял `catch {}` — то есть причина отказа молчала: оператор
    // не мог отличить «SMTP не настроен» от «сломан шаблон письма» от «упал
    // наш код». Это ровно тот класс «ошибка, которую глотают молча».
    // Адрес почты в журнал НЕ пишем: это персональные данные, а в лог им
    // не место (см. комментарий в `lib/auth/oidc.ts` и канон проекта).
    console.error(
      '[notify/subscribe] письмо не ушло:',
      errorReason(error),
    )
    //
    // ⚠️ ГДЕ БЫЛА ПОТЕРЯ (разбор #498): у ПРЕЖНЕЙ pending-строки мы уже
    // повернули токен — то есть ссылка из ПЕРВОГО письма (которое человек
    // получил и по которой мог уже прийти) перестала работать: в базе лежит
    // новый хэш, а письма с ним мы не доставили. Человек нажимает рабочую
    // ссылку — «Ссылка недействительна». Отказ SMTP (а он у боевого SMTP
    // случается) ломал подтверждение безвозвратно.
    //
    // Теперь: свежесозданную строку откатываем (не копить неподтверждаемые
    // заявки), а прежнюю — возвращаем к ПРЕЖНЕМУ токену, чтобы ссылка из
    // первого письма снова работала.
    //
    // ⚠️ НО ТОЛЬКО ЕСЛИ СТРОКА ВСЁ ЕЩЁ НАША (промт КАРМАНА #1459, замер 09.12).
    // Откат смотрит, какой токен в строке СЕЙЧАС: если за это время строку
    // заняла другая заявка (двойной клик, повтор запроса — она нашла строку,
    // повернула токен и ушла письмом), то на строке стоит ЖИВАЯ ссылка из
    // чужого письма, и откат её бы сломал. Прежний откат смотрел только на то,
    // как строка появилась, — и удалял чужую строку целиком.
    if (createdId !== null) {
      await rollbackSubscriberAfterMailFailure(payload, {
        id: createdId,
        ourTokenHash: tokenHash,
        previousTokenHash: null,
        created: true,
      })
    } else if (rotatedId !== null) {
      await rollbackSubscriberAfterMailFailure(payload, {
        id: rotatedId,
        ourTokenHash: tokenHash,
        previousTokenHash,
        created: false,
      })
    }
    return NextResponse.json({ error: SUBSCRIBE_ERROR_MAIL_FAILED }, { status: 502 })
  }

  return NextResponse.json({ ok: true })
}
