import type { Payload, Where } from 'payload'

import { ESA_SUB_FIELD } from '../fields/esaSub'
import {
  VISITOR_FACT_KEY_FIELD,
  VISITOR_FACT_SOURCE_FIELD,
  VISITOR_FACT_VALUE_FIELD,
  VISITOR_FACT_VERIFIED_AT_FIELD,
  type VisitorFactFields,
} from '../fields/visitorFacts'
import { VISITOR_LAST_SEEN_FIELD } from '../fields/visitors'
import { esaSubWhere } from './esaSub'
import {
  FACT_SOURCE_SELF,
  factWriteOk,
  isFactKey,
  validateFactValue,
  type FactInput,
  type FactKey,
  type FactWriteResult,
} from './facts'

// ── Профиль жителя: чтение и запись фактов ───────────────────────────────────
//
// Факты живут здесь, в проекте (пилот #386, D-178). Правила записи — здесь же,
// потому что «кто и как спрашивает» — это решение проекта, а не коллекции:
// закрытый набор вопросов живёт в `lib/facts.ts`.
//
// ⚠️ ИМЕНА ПОЛЕЙ — КОНТРАКТЫ, И БЕРУТСЯ ИЗ ОБЩИХ МЕСТ (промт КАРМАНА #1211,
// замер 04.12). Имя поля идентификатора ЕСА — `ESA_SUB_FIELD` (объявление:
// `fields/esaSub.ts`), условие «запись по идентификатору» — `esaSubWhere`
// (`lib/esaSub.ts`). Раньше имя поля было написано руками в шести местах
// этого модуля и в правиле доступа (`access/ownRecord.ts`), и разъезд с
// объявлением был МОЛЧАЛИВЫМ: переименуй поле — и посетитель просто перестанет
// видеть свою запись.
//
// ⚠️ ПОЧЕМУ ПАРАМЕТР НАЗЫВАЕТСЯ `sub`, А НЕ `esaSub`. `esaSub` — ИМЯ ПОЛЯ,
// `sub` — ЗНАЧЕНИЕ (идентификатор ЕСА из токена). Разведение нужно не для
// красоты: пока имя поля и имя переменной совпадали, литерал поля жил в коде
// вперемешку с переменной, и сторож «имя поля руками не пишется» не мог
// отличить одно от другого.
//
// ⚠️ ТО ЖЕ — ПРО ВОПРОС (`key`, А НЕ `factKey`). `factKey` — имя поля
// коллекции, `key` — значение (вопрос из закрытого набора). И здесь действует
// то же правило: имя поля, которое уходит в данные (тело записи, фильтр,
// сортировка), берётся из общего места (`fields/visitorFacts.ts`), а имя
// переменной — нет. Иначе сторож не отличил бы одно от другого.

export type VisitorFactRow = {
  id: string | number
  [ESA_SUB_FIELD]: string
} & VisitorFactFields & {
  updatedAt?: string
}

/**
 * Контракт записи факта — рядом с контрактом факта (`lib/facts.ts`):
 * `FactInput` (тело запроса) и `FactWriteResult` (ответ записи).
 */

/**
 * Один факт — одна строка.
 *
 * ⚠️ БД этого НЕ гарантирует: у `visitor-facts` нет уникального ограничения
 * на пару (`esaSub`, `factKey`) — в отличие от `visitors.esaSub`, где
 * `unique: true` стоит. Два параллельных POST'а одного и того же факта
 * (двойной клик, повтор запроса) находят запись по очереди и оба создают
 * свою: получается две строки на один вопрос.
 *
 * Поэтому код не полагается на уникальность, которой нет: при чтении дубли
 * сворачиваются (свежайшая строка побеждает), а при записи записи одного
 * вопроса идут ПО ОЧЕРЕДИ (см. `withFactWriteLock` ниже) — то есть в базе
 * после записи снова одна строка на факт.
 *
 * Ограничение на уровне БД — отдельный вопрос: это миграция, то есть изменение
 * схемы прод-БД, а оно делается по слову владельца (пункт в
 * `PENDING_FOLLOWUPS.md`). Очередь в процессе закрывает гонку на нашем
 * (однопроцессном) сервере; несколько инстансов сервера потребовали бы
 * уникального индекса.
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
 * Отбор строк фактов — ОДНО место.
 *
 * ⚠️ БЫЛО ДВЕ КОПИИ (промт КАРМАНА #1188). «Чьи факты» было написано дважды:
 * в `upsertFact` (своим `where` с `esaSub` И `factKey`) и в `findFactRows`
 * (своим `where` с одним `esaSub`). Правило, написанное дважды, разъезжается
 * при первой же правке: достаточно поменять имя поля `esaSub` в одном месте —
 * и запись факта начнёт искать строки по другому полю, то есть молча перестанет
 * находить свою запись (а человек увидит «факт сохранён», а в базе будет
 * новая строка рядом со старой).
 *
 * Теперь отбор один — здесь, а потребители берут его.
 */
const factRowsWhere = (sub: string, key?: FactKey): Where => {
  const own = esaSubWhere(sub)
  if (!key) return own
  return { and: [own, { [VISITOR_FACT_KEY_FIELD]: { equals: key } }] }
}

/**
 * Строки фактов — по жителю и (необязательно) по вопросу.
 *
 * Предел и сортировка — как были: для всех фактов сортировка по вопросу, для
 * одного вопроса — без неё (порядок строк решает только то, какая из них будет
 * обновлена, а выход один и тот же).
 */
const findFactRows = async (
  payload: Payload,
  sub: string,
  key?: FactKey,
): Promise<VisitorFactRow[]> => {
  const found = await payload.find({
    collection: 'visitor-facts',
    where: factRowsWhere(sub, key),
    // Не одна строка: поймать дубли, оставшиеся от гонки, и свести их к одной.
    limit: key ? 50 : 200,
    ...(key ? {} : { sort: VISITOR_FACT_KEY_FIELD }),
    overrideAccess: true,
  })
  return found.docs as VisitorFactRow[]
}

/**
 * Очередь записи одного факта.
 *
 * ⚠️ ЗАЧЕМ (промт КАРМАНА #1188, замер 04.12 на живой БД). Две параллельные
 * записи одного и того же вопроса (двойной клик по «Сохранить», повтор
 * запроса) обе не находят строку и обе создают свою — то есть в базе
 * остаются ДВЕ строки на один вопрос. Замерено на живой БД:
 * `Promise.all([upsertFact(...), upsertFact(...)])` → оба запроса выполнены
 * (fulfilled), в таблице `visitor-facts` — две строки с одним и тем же
 * (`esaSub`, `factKey`).
 *
 * Читающий путь дубли сворачивает (`collapseFacts`), то есть человек видит один
 * факт, — но мусор в базе остаётся: он виден в админке, и он не даст потом
 * поставить уникальный индекс на пару (миграция сломается на существующих
 * дублях).
 *
 * Очередь в процессе — единственный способ закрыть гонку БЕЗ миграции схемы
 * (уникальный индекс = слово владельца, см. `PENDING_FOLLOWUPS.md`): второй
 * запрос ждёт первый, находит его строку и ОБНОВЛЯЕТ её, а не создаёт вторую.
 *
 * Граница честно названа: очередь живёт в процессе, то есть на одном
 * инстансе сервера (наш бокс — один процесс Next). Несколько инстансов
 * потребовали бы уникального индекса в БД.
 */
const factWriteTails = new Map<string, Promise<void>>()

/**
 * Выполнить `run` так, чтобы для того же ключа оно шло ПО ОЧЕРЕДИ.
 *
 * Ключ снимается, когда очередь опустела, — иначе карта росла бы вечно.
 */
const withFactWriteLock = async <T>(lockKey: string, run: () => Promise<T>): Promise<T> => {
  const previous = factWriteTails.get(lockKey)
  // `previous` всегда разрешён (ошибка прошлой записи не должна останавливать
  // следующую), но `run` на всякий случай вызывается и при отказе.
  const result = previous ? previous.then(run, run) : run()
  const tail = result.then(
    () => undefined,
    () => undefined,
  )
  factWriteTails.set(lockKey, tail)
  try {
    return await result
  } finally {
    // Снимает ключ только последний в очереди: если за нами уже встал
    // следующий, ключ нужен ему.
    if (factWriteTails.get(lockKey) === tail) factWriteTails.delete(lockKey)
  }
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
  sub: string,
  input: FactInput,
): Promise<FactWriteResult> => {
  if (!isFactKey(input.key)) return { ok: false, error: 'неизвестный вопрос' }
  const checked = validateFactValue(input.key, input.value)
  if (!checked.ok) return { ok: false, error: checked.error }
  // Ключ — уже проверенный вопрос из закрытого набора (`FactKey`).
  const key: FactKey = input.key

  // Запись одного вопроса — по очереди (см. `withFactWriteLock`): иначе две
  // параллельные записи создают две строки на один факт.
  return withFactWriteLock(`${sub}::${key}`, async () => {
    const rows = await findFactRows(payload, sub, key)

    const data = {
      // Имена полей — из общего места (`fields/visitorFacts.ts`): тело записи
      // уходит в базу, и рукописное имя здесь означало бы, что переименование
      // поля тихо перестаёт работать.
      [VISITOR_FACT_VALUE_FIELD]: checked.value,
      [VISITOR_FACT_SOURCE_FIELD]: FACT_SOURCE_SELF,
      [VISITOR_FACT_VERIFIED_AT_FIELD]: null,
    }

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
          // Имя поля — из общего места (`fields/esaSub.ts` → `ESA_SUB_FIELD`,
          // `fields/visitorFacts.ts` → `VISITOR_FACT_KEY_FIELD`).
          [ESA_SUB_FIELD]: sub,
          [VISITOR_FACT_KEY_FIELD]: key,
          ...data,
        },
        overrideAccess: true,
      })
    }

    return factWriteOk(key, checked.value)
  })
}

/** Все факты жителя — по `sub`, без чужих. Дубли одного вопроса — одна строка. */
export const loadFacts = async (payload: Payload, sub: string): Promise<VisitorFactRow[]> =>
  collapseFacts(await findFactRows(payload, sub))

/**
 * Запись посетителя по идентификатору ЕСА — ОДНО правило на модуль.
 *
 * ⚠️ БЫЛО ДВА МЕСТА (промт КАРМАНА #0, замер 10.12). Поиск записи посетителя
 * был написан руками дважды в этом же файле: здесь (помощник `findVisitor`) и
 * ещё раз в `deleteProfile` — тот же запрос, побайтно: та же коллекция, тот же
 * отбор (`esaSubWhere`), тот же предел, тот же `overrideAccess`, тот же первый
 * документ.
 *
 * Расхождение копий молчаливое: правка одной (например, смена отбора на «по
 * `sub` и по дате») оставляла вторую старой, а ломалось ровно то, что читает
 * человек: удаление профиля переставало удалять запись посетителя, и та
 * оставалась в базе навсегда.
 */
const findVisitor = async (
  store: VisitorFinder,
  sub: string,
): Promise<VisitorRow | undefined> => {
  const found = await store.find({
    collection: 'visitors',
    where: esaSubWhere(sub),
    limit: 1,
    overrideAccess: true,
  })
  return found.docs[0]
}

/**
 * Удаление профиля: факты и запись посетителя. Порядок именно такой — сначала
 * факты, потом посетитель: если падение между шагами, останется висящая
 * запись посетителя без фактов (её видно только админу), а не факты без
 * посетителя (их уже никто не найдёт).
 *
 * ⚠️ Факты берутся БЕЗ свёртки: удалить надо все строки, включая дубли —
 * иначе «удалить профиль» оставил бы после себя половину записи.
 *
 * ⚠️ Запись посетителя ищется тем же правилом, что и при входе (`findVisitor`):
 * раньше запрос был написан здесь руками — вторая копия одного правила в
 * одном файле (промт КАРМАНА #0, замер 10.12).
 */
export const deleteProfile = async (payload: Payload, sub: string): Promise<void> => {
  const facts = await findFactRows(payload, sub)
  for (const fact of facts) {
    await payload.delete({
      collection: 'visitor-facts',
      id: fact.id,
      overrideAccess: true,
    })
  }

  const visitor = await findVisitor({ find: (args) => payload.find(args) }, sub)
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
 *
 * ⚠️ ИМЯ ПОЛЯ — ИЗ ОБЩЕГО МЕСТА (`fields/esaSub.ts` → `ESA_SUB_FIELD`). Раньше
 * тип стора описывал `where` как `{ esaSub: { equals: string } }` — то есть
 * запрещал сменить имя поля, не меняя тип, а сам тип и не совпадал бы с тем,
 * что пишет сервер.
 */
export type VisitorStore = {
  find: (args: {
    collection: 'visitors'
    where: Where
    limit: number
    overrideAccess: true
  }) => Promise<{ docs: VisitorRow[] }>
  create: (args: {
    collection: 'visitors'
    data: { [ESA_SUB_FIELD]: string; [VISITOR_LAST_SEEN_FIELD]: string }
    overrideAccess: true
  }) => Promise<{ id: string | number }>
  update: (args: {
    collection: 'visitors'
    id: string | number
    data: { [VISITOR_LAST_SEEN_FIELD]: string }
    overrideAccess: true
  }) => Promise<unknown>
}

/**
 * Только поиск записи посетителя — отдельный тип.
 *
 * ⚠️ Зачем (промт КАРМАНА #0, замер 10.12). Правило «найти запись посетителя
 * по `sub`» нужно и при входе (`touchVisitor`), и при удалении профиля
 * (`deleteProfile`) — а раньше оно было написано руками дважды. Чтобы правило
 * жило в одном месте, его помощник (`findVisitor`) должен принимать только то,
 * что ему нужно, — иначе удаление профиля зависело бы от лишнего (создания и
 * обновления записи).
 */
export type VisitorFinder = {
  find: VisitorStore['find']
}

/**
 * Запись посетителя: создать при первом входе, дальше — обновить «последний
 * вход».
 *
 * ⚠️ ИМЯ ПОЛЯ — ИЗ ОБЩЕГО МЕСТА (`fields/visitors.ts` →
 * `VISITOR_LAST_SEEN_FIELD`). Раньше имя поля «последний вход» было написано
 * руками здесь (тело записи, тип стора) и в объявлении коллекции, и разъезд
 * был МОЛЧАЛИВЫМ: поле не `required` и не участвует ни в одном отборе, то
 * есть Payload тихо выбросил бы неизвестное свойство — отметка «последний
 * вход» перестала бы обновляться (а по ней считается ретеншн), и ни ошибки,
 * ни записи в журнале (промт КАРМАНА #1232).
 *
 * ⚠️ ПОЧЕМУ ПАРАМЕТР НАЗЫВАЕТСЯ `seenAt`, А НЕ `lastSeenAt`. `lastSeenAt` —
 * ИМЯ ПОЛЯ, `seenAt` — ЗНАЧЕНИЕ (отметка времени). Разведение нужно не для
 * красоты: пока имя поля и имя переменной совпадали, литерал поля жил в коде
 * вперемешку с переменной, и сторож «имя поля руками не пишется» не мог
 * отличить одно от другого.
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
  sub: string,
  seenAt: string,
): Promise<void> => {
  const visitor = await findVisitor(store, sub)
  if (visitor) {
    await store.update({
      collection: 'visitors',
      id: visitor.id,
      data: { [VISITOR_LAST_SEEN_FIELD]: seenAt },
      overrideAccess: true,
    })
    return
  }

  try {
    await store.create({
      collection: 'visitors',
      data: {
        // Имена полей — из общих мест (`fields/esaSub.ts` → `ESA_SUB_FIELD`,
        // `fields/visitors.ts` → `VISITOR_LAST_SEEN_FIELD`).
        [ESA_SUB_FIELD]: sub,
        [VISITOR_LAST_SEEN_FIELD]: seenAt,
      },
      overrideAccess: true,
    })
  } catch (err) {
    const raced = await findVisitor(store, sub).catch(() => undefined)
    if (!raced) throw err
    await store.update({
      collection: 'visitors',
      id: raced.id,
      data: { [VISITOR_LAST_SEEN_FIELD]: seenAt },
      overrideAccess: true,
    })
  }
}
