// Разбор JSON-тела запроса для API-роутов.
//
// ⚠️ ПОЧЕМУ ОТДЕЛЬНЫЙ МОДУЛЬ (промт КАРМАНА #887, замер 02.12):
// `request.json()` на теле `null` НЕ бросает исключение — `JSON.parse('null')`
// даёт `null`. Значит `catch` вокруг разбора не срабатывал, и дальше обращение
// к полю тела (`body.email`, `body.key`, `body.vkPostId`) падало
// `TypeError: Cannot read properties of null` — то есть клиентский 400
// превращался в 500. Замерено на трёх маршрутах: `/api/notify/subscribe`,
// `/api/profile/facts`, `/api/ingest/posts`.
//
// ПРАВИЛО: тело — объект. `null` — не объект, поэтому это «тело не разобрано»:
// маршрут отвечает 400 той же строкой, что и на нечитаемый JSON (тексты
// ответов не менялись — их ждёт приёмник). Массив, строка и число оставлены
// как были: маршрут они не роняют — нужных полей в них нет, и их отсекают
// проверки ниже по коду.
//
// Раньше в каждом из трёх роутов был свой `try { body = await request.json() }
// catch { … }` — то есть одно и то же правило разбора в трёх копиях.

export type JsonBodyResult<T> = { ok: true; body: T } | { ok: false }

/**
 * Тело запроса — объект или «разбора нет».
 *
 * `ok: false` означает ровно одно: отвечать 400 (текст ошибки — у маршрута
 * свой, он не менялся).
 */
export const readJsonBody = async <T>(request: Request): Promise<JsonBodyResult<T>> => {
  let raw: unknown
  try {
    raw = await request.json()
  } catch {
    return { ok: false }
  }
  if (raw === null) return { ok: false }
  return { ok: true, body: raw as T }
}
