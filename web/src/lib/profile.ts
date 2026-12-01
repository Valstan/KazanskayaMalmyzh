import type { Payload } from 'payload'

import { FACT_SOURCE_SELF, isFactKey, validateFactValue, type FactKey } from './facts'

// ── Профиль жителя: чтение и запись фактов ───────────────────────────────────
//
// Факты живут здесь, в проекте (пилот #386, D-178). Правила записи — здесь же,
// потому что «кто и как спрашивает» — это решение проекта, а не коллекции:
// закрытый набор вопросов живёт в `lib/facts.ts`.

export type VisitorFactRow = {
  id: string | number
  esaSub: string
  factKey: string
  value: string
  source?: string | null
  verifiedAt?: string | null
  updatedAt?: string
}

export type FactInput = { key: string; value: unknown }

export type FactWriteResult =
  | { ok: true; key: FactKey; value: string }
  | { ok: false; error: string }

/**
 * Один факт — одна строка.
 *
 * ⚠️ БД этого НЕ гарантирует: у `visitor-facts` нет уникального ограничения
 * на пару (`esaSub`, `factKey`) — в отличие от `visitors.esaSub`, где
 * `unique: true` стоит. Два параллельных POST'а одного и того же факта
 * (двойной клик, повтор запроса) находят запись по очереди и оба создают
 * свою: получается две строки на один вопрос, и в профиле факт показывается
 * дважды.
 *
 * Поэтому код не полагается на уникальность, которой нет: при чтении дубли
 * сворачиваются (свежайшая строка побеждает), а при записи лишние строки
 * удаляются — после любой успешной записи в базе снова одна строка на факт.
 * Ограничение на уровне БД — отдельный вопрос: это миграция, то есть изменение
 * схемы прод-БД, а оно делается по слову владельца (пункт в
 * `PENDING_FOLLOWUPS.md`).
 */
export const collapseFacts = (rows: VisitorFactRow[]): VisitorFactRow[] => {
  const byKey = new Map<string, VisitorFactRow>()
  for (const row of rows) {
    const prev = byKey.get(row.factKey)
    if (!prev) {
      byKey.set(row.factKey, row)
      continue
    }
    // `updatedAt` — ISO-строка, сравнение посимвольное = сравнение по времени.
    if ((row.updatedAt ?? '') > (prev.updatedAt ?? '')) byKey.set(row.factKey, row)
  }
  return [...byKey.values()]
}

/**
 * Запись факта: серверная, единственная. Значение проверяется по реестру
 * вопросов, источник всегда `self`, `verifiedAt` всегда пуст.
 *
 * ⚠️ Почему при обновлении факта `verifiedAt` обнуляется: подтвердить факт
 * может ИСТОЧНИК, а не житель. Если бы при правке подтверждение сохранялось,
 * житель мог бы отредактировать значение и остаться «подтверждённым» — то
 * есть получить обещание от факта, который никто не проверял.
 */
export const upsertFact = async (
  payload: Payload,
  esaSub: string,
  input: FactInput,
): Promise<FactWriteResult> => {
  if (!isFactKey(input.key)) return { ok: false, error: 'неизвестный вопрос' }
  const checked = validateFactValue(input.key, input.value)
  if (!checked.ok) return { ok: false, error: checked.error }

  const existing = await payload.find({
    collection: 'visitor-facts',
    where: {
      and: [{ esaSub: { equals: esaSub } }, { factKey: { equals: input.key } }],
    },
    // Не одна строка: поймать дубли, оставшиеся от гонки, и свести их к одной.
    limit: 50,
    overrideAccess: true,
  })

  const data = {
    value: checked.value,
    source: FACT_SOURCE_SELF,
    verifiedAt: null,
  }

  const rows = existing.docs as VisitorFactRow[]
  if (rows.length > 0) {
    const [main, ...dups] = rows
    await payload.update({
      collection: 'visitor-facts',
      id: main.id,
      data,
      overrideAccess: true,
    })
    // Дубли, оставшиеся от гонки, убираем: один факт — одна строка.
    for (const dup of dups) {
      await payload.delete({
        collection: 'visitor-facts',
        id: dup.id,
        overrideAccess: true,
      })
    }
  } else {
    await payload.create({
      collection: 'visitor-facts',
      data: {
        esaSub,
        factKey: input.key,
        ...data,
      },
      overrideAccess: true,
    })
  }

  return { ok: true, key: input.key, value: checked.value }
}

/** Все строки фактов жителя — по `sub`, без свёртки (см. `collapseFacts`). */
const findFactRows = async (payload: Payload, esaSub: string): Promise<VisitorFactRow[]> => {
  const found = await payload.find({
    collection: 'visitor-facts',
    where: { esaSub: { equals: esaSub } },
    limit: 200,
    sort: 'factKey',
    overrideAccess: true,
  })
  return found.docs as VisitorFactRow[]
}

/** Все факты жителя — по `sub`, без чужих. Дубли одного вопроса — одна строка. */
export const loadFacts = async (payload: Payload, esaSub: string): Promise<VisitorFactRow[]> =>
  collapseFacts(await findFactRows(payload, esaSub))

/**
 * Удаление профиля: факты и запись посетителя. Порядок именно такой — сначала
 * факты, потом посетитель: если падение между шагами, останется висящая
 * запись посетителя без фактов (её видно только админу), а не факты без
 * посетителя (их уже никто не найдёт).
 *
 * ⚠️ Факты берутся БЕЗ свёртки: удалить надо все строки, включая дубли —
 * иначе «удалить профиль» оставил бы после себя половину записи.
 */
export const deleteProfile = async (payload: Payload, esaSub: string): Promise<void> => {
  const facts = await findFactRows(payload, esaSub)
  for (const fact of facts) {
    await payload.delete({
      collection: 'visitor-facts',
      id: fact.id,
      overrideAccess: true,
    })
  }

  const visitors = await payload.find({
    collection: 'visitors',
    where: { esaSub: { equals: esaSub } },
    limit: 1,
    overrideAccess: true,
  })
  const visitor = visitors.docs[0] as { id: string | number } | undefined
  if (visitor) {
    await payload.delete({
      collection: 'visitors',
      id: visitor.id,
      overrideAccess: true,
    })
  }
}

// ── Ответ «удалить профиль» ────────────────────────────────────────────────

export type DeleteProfileOutcome =
  | { deleted: true }
  | { deleted: false; error: string }

/**
 * Что делать по ответу маршрута удаления профиля.
 *
 * ⚠️ Ответ сервера раньше вообще не проверялся: клиент ждал `fetch` и уводил
 * человека на главную в `finally` — то есть и при 401, и при 500 страница
 * выглядела как «профиль удалён», хотя данные оставались на месте. Обещание
 * страницы («удаляются все указанные данные и запись о посещении») должно
 * выполняться, а не просто показываться.
 */
export const deleteProfileOutcome = (status: number): DeleteProfileOutcome =>
  status >= 200 && status < 300
    ? { deleted: true }
    : {
        deleted: false,
        error:
          status === 401
            ? 'Сессия закончилась — войдите заново, и профиль удалится.'
            : 'Не получилось удалить профиль — попробуйте ещё раз.',
      }

// ── Запись посетителя при входе ─────────────────────────────────────────────

export type VisitorRow = { id: string | number }

/**
 * Минимум от payload, который нужен этой логике: так её можно проверить тестом
 * без БД (как `SubscriberFinder` в `lib/notify.ts`).
 */
export type VisitorStore = {
  find: (args: {
    collection: 'visitors'
    where: { esaSub: { equals: string } }
    limit: number
    overrideAccess: true
  }) => Promise<{ docs: VisitorRow[] }>
  create: (args: {
    collection: 'visitors'
    data: { esaSub: string; lastSeenAt: string }
    overrideAccess: true
  }) => Promise<{ id: string | number }>
  update: (args: {
    collection: 'visitors'
    id: string | number
    data: { lastSeenAt: string }
    overrideAccess: true
  }) => Promise<unknown>
}

const findVisitor = async (
  store: VisitorStore,
  esaSub: string,
): Promise<VisitorRow | undefined> => {
  const found = await store.find({
    collection: 'visitors',
    where: { esaSub: { equals: esaSub } },
    limit: 1,
    overrideAccess: true,
  })
  return found.docs[0]
}

/**
 * Запись посетителя: создать при первом входе, дальше — обновить «последний
 * вход».
 *
 * ⚠️ ГОНКА. Идентификатор `esaSub` уникален (`collections/Visitors.ts`:
 * `unique: true`), а запись создаёт сервер в момент обмена кода на токен. Два
 * параллельных входа одного жителя (двойной клик, две вкладки, повтор запроса)
 * оба не находят строку и оба вставляют свою: вторая вставка отвергается
 * уникальным индексом. Раньше эта ошибка уходила наружу — то есть вход
 * «честного человека» заканчивался редиректом `/profile?auth=failed`, хотя
 * токен был верный.
 *
 * Отказ по уникальному индексу — это «уже есть», а не поломка: тот же приём
 * уже применён в приёмнике подписки (`app/api/notify/subscribe/route.ts`).
 * Поэтому при отказе перечитываем строку и обновляем её. Если строки нет,
 * отказ не про уникальный индекс (упала база) — отдаём его наружу, молчать
 * нельзя.
 */
export const touchVisitor = async (
  store: VisitorStore,
  esaSub: string,
  lastSeenAt: string,
): Promise<void> => {
  const visitor = await findVisitor(store, esaSub)
  if (visitor) {
    await store.update({
      collection: 'visitors',
      id: visitor.id,
      data: { lastSeenAt },
      overrideAccess: true,
    })
    return
  }

  try {
    await store.create({
      collection: 'visitors',
      data: { esaSub, lastSeenAt },
      overrideAccess: true,
    })
  } catch (err) {
    const raced = await findVisitor(store, esaSub).catch(() => undefined)
    if (!raced) throw err
    await store.update({
      collection: 'visitors',
      id: raced.id,
      data: { lastSeenAt },
      overrideAccess: true,
    })
  }
}
