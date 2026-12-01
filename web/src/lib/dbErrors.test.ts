import { describe, expect, it } from 'vitest'

import { isUniqueViolation } from './dbErrors'

// Отказ по уникальному индексу и отказ проверки поля приходят в Payload ОДНИМ
// классом (`ValidationError`). Формы — замерены на живой БД (разбор #480):
//
//   уникальный индекс: data.errors[0] = { message: 'Value must be unique',
//                                         path: null, tableName: 'posts' }
//   проверка поля:     data.errors[0] = { label: 'Почта',
//                                         message: 'Почта не проходит проверку',
//                                         path: 'email' }

const uniqueViolation = {
  name: 'ValidationError',
  message: 'The following field is invalid: ',
  data: {
    collection: 'posts',
    errors: [{ message: 'Value must be unique', path: null, tableName: 'posts' }],
  },
}

const fieldViolation = {
  name: 'ValidationError',
  message: 'The following field is invalid: ',
  data: {
    collection: 'subscribers',
    errors: [{ label: 'Почта', message: 'Почта не проходит проверку', path: 'email' }],
  },
}

describe('отказ по уникальному индексу', () => {
  it('узнаётся по содержимому ошибки', () => {
    expect(isUniqueViolation(uniqueViolation)).toBe(true)
  })

  it('отказ проверки поля — это не уникальный индекс', () => {
    expect(isUniqueViolation(fieldViolation)).toBe(false)
  })

  it('обычная ошибка — не уникальный индекс', () => {
    expect(isUniqueViolation(new Error('соединение потеряно'))).toBe(false)
    expect(isUniqueViolation(undefined)).toBe(false)
    expect(isUniqueViolation(null)).toBe(false)
    expect(isUniqueViolation({})).toBe(false)
    expect(isUniqueViolation({ data: { errors: 'не массив' } })).toBe(false)
  })

  it('коллекция, названная в ошибке, должна совпадать с ожидаемой', () => {
    expect(isUniqueViolation(uniqueViolation, 'posts')).toBe(true)
    expect(isUniqueViolation(uniqueViolation, 'subscribers')).toBe(false)
  })
})
