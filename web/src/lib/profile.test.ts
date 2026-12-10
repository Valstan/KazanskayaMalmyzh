import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { VisitorFacts } from '../collections/VisitorFacts'
import { ESA_SUB_FIELD } from '../fields/esaSub'

import { relPath, sourceFiles, withoutComments } from './testSupport'
import {
  collapseFacts,
  deleteProfileOutcome,
  touchVisitor,
  upsertFact,
  type VisitorFactRow,
  type VisitorRow,
  type VisitorStore,
} from './profile'

// Факт жителя — одна строка. В БД этого не гарантирует ничто: у
// `visitor-facts` нет уникального ограничения на пару (`esaSub`, `factKey`),
// поэтому параллельные записи одного вопроса оставили бы дубли. Код обязан
// вести себя так, чтобы дубль не дошёл до человека — и не остался в баке.
//
// ⚠️ ГОНКА (промт КАРМАНА #1188, замер 04.12 на живой БД). Две параллельные
// записи одного и того же вопроса (двойной клик по «Сохранить», повтор
// запроса) обе не находили строку и обе создавали свою: в таблице
// `visitor-facts` оставалось ДВЕ строки на один факт. Читающий путь дубли
// сворачивает (человек видит один факт), но мусор в базе остаётся: он виден в
// админке и не даст потом поставить уникальный индекс на пару. Теперь записи
// одного вопроса идут по очереди (`withFactWriteLock`).

const row = (id: number, factKey: string, updatedAt?: string): VisitorFactRow => ({
  id,
  esaSub: 'sub-1',
  factKey,
  value: 'veteran',
  source: 'self',
  verifiedAt: null,
  ...(updatedAt ? { updatedAt } : {}),
})

describe('collapseFacts — один факт, одна строка', () => {
  it('обычный набор не меняется', () => {
    const rows = [row(1, 'benefit_category'), row(2, 'children_count')]
    expect(collapseFacts(rows)).toHaveLength(2)
  })

  it('дубли одного вопроса сворачиваются в одну строку', () => {
    const rows = [
      row(1, 'benefit_category', '2026-11-01T09:00:00.000Z'),
      row(2, 'benefit_category', '2026-11-02T09:00:00.000Z'),
    ]
    const collapsed = collapseFacts(rows)
    expect(collapsed).toHaveLength(1)
  })

  it('побеждает свежайшая строка', () => {
    const rows = [
      row(1, 'benefit_category', '2026-11-01T09:00:00.000Z'),
      row(2, 'benefit_category', '2026-11-02T09:00:00.000Z'),
      row(3, 'benefit_category', '2026-10-31T09:00:00.000Z'),
    ]
    const collapsed = collapseFacts(rows)
    expect(collapsed).toHaveLength(1)
    expect(collapsed[0]!.id).toBe(2)
  })

  it('без updatedAt остаётся первая строка — порядок не должен зависеть от часов', () => {
    const rows = [row(7, 'benefit_category'), row(8, 'benefit_category')]
    const collapsed = collapseFacts(rows)
    expect(collapsed).toHaveLength(1)
    expect(collapsed[0]!.id).toBe(7)
  })

  it('разные вопросы не сливаются', () => {
    const rows = [
      row(1, 'benefit_category', '2026-11-01T09:00:00.000Z'),
      row(2, 'benefit_category', '2026-11-02T09:00:00.000Z'),
      row(3, 'children_count', '2026-11-01T09:00:00.000Z'),
    ]
    const collapsed = collapseFacts(rows)
    expect(collapsed).toHaveLength(2)
    expect(collapsed.map((r) => r.factKey).sort()).toEqual(['benefit_category', 'children_count'])
  })
})

// ── Гонка записи одного факта ───────────────────────────────────────────────
//
// Минимум от payload, который нужен записи факта: так гонку можно повторить
// без БД — ровно как `touchVisitor` проверяется своей заглушкой.

type StoredFact = {
  id: number
  esaSub: string
  factKey: string
  value: string
  source?: string | null
  verifiedAt?: string | null
}

const fakeFactsStore = () => {
  const rows: StoredFact[] = []
  const calls = { find: 0, create: 0, update: 0, delete: 0 }
  const store = {
    find: async (args: { where?: unknown }) => {
      calls.find += 1
      // Отбор здесь не разбираем — важна гонка, а не синтаксис `where`.
      void args
      return { docs: rows.map((r) => ({ ...r })) }
    },
    create: async (args: { data: StoredFact }) => {
      calls.create += 1
      const row: StoredFact = { ...args.data, id: rows.length + 1 }
      rows.push(row)
      return { id: row.id }
    },
    update: async (args: { id: number; data: Partial<StoredFact> }) => {
      calls.update += 1
      const row = rows.find((r) => r.id === args.id)
      if (row) Object.assign(row, args.data)
      return { id: args.id }
    },
    delete: async (args: { id: number }) => {
      calls.delete += 1
      const at = rows.findIndex((r) => r.id === args.id)
      if (at >= 0) rows.splice(at, 1)
      return { id: args.id }
    },
  }
  return { store, rows, calls }
}

describe('upsertFact — гонка двух записей одного вопроса', () => {
  it('две параллельные записи оставляют одну строку', async () => {
    const { store, rows, calls } = fakeFactsStore()

    const results = await Promise.all([
      upsertFact(store as never, 'sub-1', { key: 'children_count', value: 3 }),
      upsertFact(store as never, 'sub-1', { key: 'children_count', value: 3 }),
    ])

    expect(results.every((r) => r.ok)).toBe(true)
    // Главное: в базе одна строка на вопрос, а не две.
    expect(rows).toHaveLength(1)
    expect(rows[0]!.value).toBe('3')
    // Вторая запись не создаёт вторую строку, а обновляет первую.
    expect(calls.create).toBe(1)
    expect(calls.update).toBe(1)
  })

  it('разные вопросы не мешают друг другу', async () => {
    const { store, rows } = fakeFactsStore()

    await Promise.all([
      upsertFact(store as never, 'sub-1', { key: 'children_count', value: 3 }),
      upsertFact(store as never, 'sub-1', { key: 'benefit_category', value: 'veteran' }),
    ])

    expect(rows).toHaveLength(2)
    expect(rows.map((r) => r.factKey).sort()).toEqual(['benefit_category', 'children_count'])
  })

  it('очередь не оставляет записей за собой: следующая пара идёт снова свободно', async () => {
    const { store, rows } = fakeFactsStore()

    await Promise.all([
      upsertFact(store as never, 'sub-1', { key: 'children_count', value: 3 }),
      upsertFact(store as never, 'sub-1', { key: 'children_count', value: 4 }),
    ])
    expect(rows).toHaveLength(1)
    expect(rows[0]!.value).toBe('4')

    // Третья запись после очереди — тоже одна строка (то есть очередь снята).
    await upsertFact(store as never, 'sub-1', { key: 'children_count', value: 5 })
    expect(rows).toHaveLength(1)
    expect(rows[0]!.value).toBe('5')
  })

  it('отказ записи не оставляет очередь заблокированной', async () => {
    const { store, rows, calls } = fakeFactsStore()
    const broken = {
      ...store,
      create: async () => {
        throw new Error('база упала')
      },
    }

    await expect(upsertFact(broken as never, 'sub-1', { key: 'children_count', value: 3 })).rejects.toThrow(
      'база упала',
    )

    // Следующая запись проходит (очередь не залипла на отказе).
    await upsertFact(store as never, 'sub-1', { key: 'children_count', value: 3 })
    expect(rows).toHaveLength(1)
    expect(calls.create).toBe(1)
  })
})

// ── Запись посетителя при входе ─────────────────────────────────────────────
//
// `visitors.esaSub` уникален, а запись создаёт сервер в момент обмена кода на
// токен. Два параллельных входа одного жителя оба вставляют строку, вторую
// отвергает уникальный индекс — и вход заканчивается «auth=failed», хотя
// токен был верный.

type FakeStoreScript = {
  /** Что возвращает каждый вызов `find` по порядку. */
  finds: VisitorRow[][]
  /** Отказ вставки (уникальный индекс, упавшая база). */
  createError?: Error
}

const fakeStore = (script: FakeStoreScript) => {
  const calls = { find: 0, create: 0, update: 0 }
  const updates: { id: string | number; lastSeenAt: string }[] = []
  const store: VisitorStore = {
    find: async () => {
      const docs = script.finds[Math.min(calls.find, script.finds.length - 1)] ?? []
      calls.find += 1
      return { docs }
    },
    create: async () => {
      calls.create += 1
      if (script.createError) throw script.createError
      return { id: 99 }
    },
    update: async (args) => {
      calls.update += 1
      updates.push({ id: args.id, lastSeenAt: args.data.lastSeenAt })
      return {}
    },
  }
  return { store, calls, updates }
}

describe('touchVisitor — запись посетителя при входе', () => {
  const now = '2026-12-01T10:00:00.000Z'

  it('первый вход — строка создаётся', async () => {
    const { store, calls } = fakeStore({ finds: [[]] })

    await touchVisitor(store, 'sub-1', now)

    expect(calls.create).toBe(1)
    expect(calls.update).toBe(0)
  })

  it('повторный вход — обновляется «последний вход», строка не плодится', async () => {
    const { store, calls, updates } = fakeStore({ finds: [[{ id: 5 }]] })

    await touchVisitor(store, 'sub-1', now)

    expect(calls.create).toBe(0)
    expect(calls.update).toBe(1)
    expect(updates[0]).toEqual({ id: 5, lastSeenAt: now })
  })

  it('гонка двух входов: отказ по уникальному индексу — не поломка входа', async () => {
    // Первая вставка отвергнута индексом, потому что параллельный вход уже
    // создал строку. Вход при этом честный — он не должен заканчиваться
    // «auth=failed».
    const { store, calls, updates } = fakeStore({
      finds: [[], [{ id: 7 }]],
      createError: new Error('duplicate key value violates unique constraint'),
    })

    await expect(touchVisitor(store, 'sub-1', now)).resolves.toBeUndefined()

    expect(calls.create).toBe(1)
    expect(calls.update).toBe(1)
    expect(updates[0]).toEqual({ id: 7, lastSeenAt: now })
  })

  it('настоящий отказ (упала база) — наружу, а не молча', async () => {
    const { store, calls } = fakeStore({
      finds: [[], []],
      createError: new Error('connection refused'),
    })

    await expect(touchVisitor(store, 'sub-1', now)).rejects.toThrow('connection refused')
    expect(calls.update).toBe(0)
  })
})

describe('deleteProfileOutcome — отказ не должен выглядеть как успех', () => {
  it('200 — профиль удалён', () => {
    expect(deleteProfileOutcome(200)).toEqual({ deleted: true })
  })

  it('401 — сессия закончилась, об этом и говорим', () => {
    const outcome = deleteProfileOutcome(401)
    expect(outcome.deleted).toBe(false)
    if (!outcome.deleted) expect(outcome.error).toMatch(/сесси/i)
  })

  it('500 — не получилось, и это видно', () => {
    const outcome = deleteProfileOutcome(500)
    expect(outcome.deleted).toBe(false)
    if (!outcome.deleted) expect(outcome.error.length).toBeGreaterThan(0)
  })
})

// ── Имя поля идентификатора ЕСА — из общего места ───────────────────────────
//
// ⚠️ (промт КАРМАНА #1211, замер 04.12). Имя поля идентификатора — КОНТРАКТ:
// сервер кладёт в него значение `sub` при обмене кода на токен ЕСА, а правило
// доступа («своя запись по `sub`») фильтрует по тому же полю. Раньше имя поля
// было написано руками ещё в шести местах рантайма, и разъезд с объявлением
// был МОЛЧАЛИВЫЙ: переименуй поле — и посетитель просто перестанет видеть свою
// запись (ни ошибки, ни записи в журнале).
//
// Проверяем ФАКТ: сервер кладёт значение под тем именем, которое объявлено
// полем (`fields/esaSub.ts` → `ESA_SUB_FIELD`), и набор полей — прежний.

describe('имя поля идентификатора ЕСА — из общего места', () => {
  const recorder = () => {
    const created: Record<string, unknown>[] = []
    return {
      created,
      store: {
        find: async () => ({ docs: [] }),
        create: async (args: { data: Record<string, unknown> }) => {
          created.push(args.data)
          return { id: 1 }
        },
        update: async () => ({}),
        delete: async () => ({}),
      },
    }
  }

  it('запись факта кладёт значение под именем поля', async () => {
    const { created, store } = recorder()
    await upsertFact(store as never, 'sub-1', { key: 'children_count', value: 3 })
    expect(created).toHaveLength(1)
    expect(created[0]![ESA_SUB_FIELD]).toBe('sub-1')
    // Набор полей — прежний: значение, вопрос, источник, подтверждение.
    // Имена — литералами: это «пин» контракта (переименование поля валит
    // тест), а не рукописная копия в рантайме.
    expect(Object.keys(created[0]!).sort()).toEqual(
      [ESA_SUB_FIELD, 'factKey', 'value', 'source', 'verifiedAt'].sort(),
    )
  })

  it('запись посетителя кладёт значение под именем поля', async () => {
    const { created, store } = recorder()
    await touchVisitor(store as never, 'sub-1', '2026-12-01T10:00:00.000Z')
    expect(created).toHaveLength(1)
    expect(created[0]![ESA_SUB_FIELD]).toBe('sub-1')
    expect(Object.keys(created[0]!).sort()).toEqual([ESA_SUB_FIELD, 'lastSeenAt'].sort())
  })
})

// ── Поля факта — из общего места ─────────────────────────────────────────────
//
// ⚠️ (промт КАРМАНА #1211, хвост раунда, замер 04.12). Имена полей факта
// (`factKey`, `value`, `source`, `verifiedAt`) — КОНТРАКТ, а не оформление:
// сервер кладёт в них значения, коллекция объявляет их, код читает по имени.
// Раньше имя поля было написано руками и в коллекции, и в рантайме, и разъезд
// был МОЛЧАЛИВЫМ: вопрос пропадал из профиля, значение открывалось пустым, а
// подпись «подтверждено» превращалась в «по вашим данным».

describe('поля факта — из общего места', () => {
  const recorder = () => {
    const created: Record<string, unknown>[] = []
    return {
      created,
      store: {
        find: async () => ({ docs: [] }),
        create: async (args: { data: Record<string, unknown> }) => {
          created.push(args.data)
          return { id: 1 }
        },
        update: async () => ({}),
        delete: async () => ({}),
      },
    }
  }

  it('сервер пишет ровно те поля, что объявлены в коллекции', async () => {
    // ⚠️ Проверка НЕ по написанию, а по смыслу: сервер кладёт в строку ровно те
    // поля, которые объявлены в коллекции `visitor-facts`. Переименование
    // поля в одном месте (объявление или рантайм) разъезжается здесь — то есть
    // расхождение видно, а не молчит. Работает, потому что имена полей и их
    // объявления взяты из одного модуля (`fields/visitorFacts.ts`).
    const { created, store } = recorder()
    await upsertFact(store as never, 'sub-1', { key: 'children_count', value: 3 })
    const declared = (VisitorFacts.fields as { name?: string }[]).map((f) => f.name)
    expect(Object.keys(created[0]!).sort()).toEqual(declared.filter(Boolean).sort())
  })

  it('отбор строк фактов — тот же фильтр, что и до раунда', async () => {
    // Побайтная сверка «старое vs новое»: фильтр, который уходит в базу. До
    // раунда он был написан руками, теперь то же самое — но имя поля взято из
    // общего места. Точное равенство, а не `contains`: подстрока в фильтре —
    // ровно тот класс, где фильтр целиком не ловит и запрос молча уходит в
    // «ничего не нашлось».
    const seen: unknown[] = []
    const store = {
      find: async (args: { where?: unknown }) => {
        seen.push(args.where)
        return { docs: [] }
      },
      create: async () => ({ id: 1 }),
      update: async () => ({}),
      delete: async () => ({}),
    }
    await upsertFact(store as never, 'sub-1', { key: 'children_count', value: 3 })
    expect(seen[0]).toEqual({
      and: [{ esaSub: { equals: 'sub-1' } }, { factKey: { equals: 'children_count' } }],
    })
  })
})

// ── Поиск записи посетителя — одно правило на модуль ─────────────────────────
//
// ⚠️ БЫЛО (промт КАРМАНА #0, замер 10.12). Правило «найти запись посетителя
// по идентификатору ЕСА» было написано руками ДВАЖДЫ в одном файле: в
// помощнике `findVisitor` и ещё раз в `deleteProfile` — тот же запрос,
// побайтно: та же коллекция, тот же отбор (`esaSubWhere`), тот же предел, тот
// же `overrideAccess`, тот же первый документ.
//
// ⚠️ ЧЕМ ЭТО ОПЛАЧЕНО. Расхождение копий молчаливое: правка одной (например,
// «искать по `sub` и по дате») оставляла вторую старой, а ломается ровно то,
// что читает человек: удаление профиля переставало удалять запись посетителя —
// и та оставалась в базе навсегда.
//
// ⚠️ ПОЧЕМУ СТОРОЖ СЧИТАЕТ, А НЕ ИЩЕТ (линза §3, стык 34). Копия жила ВНУТРИ
// файла-владельца, то есть читалась как «просто ещё один запрос», а правилом не
// выглядела. Проверка «владелец один» такой копии не видит — она ищет нарушителя
// ВНЕ владельца. Поэтому здесь считается, сколько раз запрос написан в проекте:
// у владельца — РОВНО ОДИН раз, у остальных — НИ РАЗУ.
//
// ⚠️ СТОРОЖ СМОТРИТ ФАКТ, А НЕ ОДНО НАПИСАНИЕ. Признак копии — пара «коллекция
// `visitors` + общий отбор `esaSubWhere(...)»», то есть запрос записи
// посетителя. Другая форма копии — отбор, написанный без `esaSubWhere` (именем
// поля руками), — её ловит сторож имени поля (`fields/esaSub.test.ts`).
describe('поиск записи посетителя — одно правило', () => {
  const SRC = resolve(process.cwd(), 'src')
  const OWNER = resolve(SRC, 'lib/profile.ts')

  /** Запрос записи посетителя в файле — сколько раз он там написан. */
  const visitorQueries = (file: string): number => {
    const code = withoutComments(readFileSync(file, 'utf8'))
    return code.match(/collection:\s*'visitors'[\s\S]{0,300}?where:\s*esaSubWhere\(/g)?.length ?? 0
  }

  it('запрос записи посетителя написан в проекте ровно один раз', () => {
    const offenders: string[] = []
    for (const file of sourceFiles(SRC)) {
      const hits = visitorQueries(file)
      if (file === OWNER) {
        if (hits !== 1) offenders.push(`${relPath(file, SRC)}: ${hits} (ожидался 1)`)
        continue
      }
      if (hits > 0) offenders.push(`${relPath(file, SRC)}: ${hits}`)
    }
    expect(offenders, 'запрос записи посетителя написан руками вне владельца').toEqual([])
  })
})
