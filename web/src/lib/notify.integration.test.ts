import { getPayload } from 'payload'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import config from '../payload.config'

import { emailFieldRule, normalizeEmail } from './notify'

// Проверка правила адреса против настоящей БД.
//
// Пока нет DATABASE_URL — набор пропускается: в CI сервис Postgres есть, а на
// машине разработчика тест без базы запускаться не должен.
//
// ЧТО ПРОВЕРЯЕМ (то, чего не видно в юнит-тестах):
//   • адрес, который принимает форма, РЕАЛЬНО сохраняется — то есть запись
//     не падает 500-кой. Раньше поле `email` проверял встроенный
//     `validations.email` Payload'а (только ASCII-домен), и адрес вроде
//     `иван@вмалмыже.рф` проходил форму, а запись ронялась ValidationError'ом;
//   • у поля — наше правило, а не встроенное Payload'а: иначе расхождение
//     вернётся вместе с обновлением Payload'а.
const DB = process.env.DATABASE_URL

const IDN_EMAIL = 'иван@вмалмыже.рф'
const ASCII_EMAIL = 'test-notify-ascii@example.invalid'

/** Адрес, прошедший нашу проверку, — иначе тест падал бы не там, где надо. */
const emailOf = (raw: string): string => {
  const email = normalizeEmail(raw)
  if (!email) throw new Error(`адрес не проходит нашу проверку: ${raw}`)
  return email
}

describe.skipIf(!DB)('правило адреса — против настоящей БД', () => {
  let payload: Awaited<ReturnType<typeof getPayload>>

  const clear = async (email: string): Promise<void> => {
    await payload.delete({
      collection: 'subscribers',
      where: { email: { equals: email } },
      overrideAccess: true,
    })
  }

  beforeAll(async () => {
    payload = await getPayload({ config })
    await clear(IDN_EMAIL)
    await clear(ASCII_EMAIL)
  }, 120_000)

  afterAll(async () => {
    await clear(IDN_EMAIL)
    await clear(ASCII_EMAIL)
    await payload.destroy?.()
  }, 60_000)

  it('адрес с кириллическим доменом сохраняется — запись не падает', async () => {
    const email = emailOf(IDN_EMAIL)
    expect(email).toBe(IDN_EMAIL)

    const created = await payload.create({
      collection: 'subscribers',
      data: { email, status: 'pending', tokenHash: 'a'.repeat(64), source: 'test' },
      overrideAccess: true,
    })
    expect(created.id).toBeDefined()

    const found = await payload.find({
      collection: 'subscribers',
      where: { email: { equals: IDN_EMAIL } },
      limit: 1,
      overrideAccess: true,
    })
    expect(found.docs).toHaveLength(1)
  }, 30_000)

  it('обычный адрес сохраняется, как и раньше', async () => {
    const created = await payload.create({
      collection: 'subscribers',
      data: {
        email: emailOf(ASCII_EMAIL),
        status: 'pending',
        tokenHash: 'b'.repeat(64),
        source: 'test',
      },
      overrideAccess: true,
    })
    expect(created.id).toBeDefined()
  }, 30_000)

  it('у поля — наше правило, а не встроенное правило Payload', () => {
    const collection = payload.config.collections.find((c) => c.slug === 'subscribers')
    const field = collection?.fields.find((f) => 'name' in f && f.name === 'email')
    const validate = field && 'validate' in field ? field.validate : undefined
    expect(validate).toBe(emailFieldRule)
  })
})
