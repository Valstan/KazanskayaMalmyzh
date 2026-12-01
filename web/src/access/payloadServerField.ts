import type { FieldAccess } from 'payload'

// Только серверный код: хук обмена кода на токен и запись сессии.
//
// Отдельно от `adminOrEditor`, где достаточно «роль есть». Здесь различие важно:
// роль — это про нашу админку, а эти правила стоят на полях, которые меняет
// серверный путь ЕСА. Посетитель, даже получив доступ к полю, не смог бы подделать
// `sub`, потому что правило всё равно спрашивает «это сервер?».
//
// Реализовано как `overrideAccess: true` в Local API — стандартный и единственный
// путь, которым сервер пишет в коллекцию минуя правила доступа. Проверка самого
// признака — в [`../lib/esa`].
//
// ⚠️ Файл называется по правилу ПОЛЯ, а не по коллекции: правило на уровне
// коллекции (`payloadServerUser`) было объявлено, но не использовалось ни одной
// коллекцией — мёртвый код (разбор #480). Правила доступа у коллекций
// `visitors` и `visitor-facts` — `ownRecordBySub` и `adminOnly`, а серверная
// запись закрыта полем `esaSub` именно здесь.

const isServerWrite = (req: unknown): boolean => {
  const context = (req as { context?: { payloadServer?: boolean } } | null)?.context
  return context?.payloadServer === true
}

export const payloadServerField: FieldAccess = ({ req }) => isServerWrite(req)
