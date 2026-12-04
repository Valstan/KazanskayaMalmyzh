import {
  VISITOR_FACT_SOURCE_FIELD,
  VISITOR_FACT_VERIFIED_AT_FIELD,
} from '../fields/visitorFacts'

// ── Факты о жителе ────────────────────────────────────────────────────────────
//
// Пилота единого профиля жителя (#386, D-178): факты живут здесь, в проекте —
// в Казанской. ПДн в vault не кладутся, KARMAN выдаёт личность и права.
//
// ⚠️ ИМЕНА ПОЛЕЙ КОЛЛЕКЦИИ — ИЗ ОБЩЕГО МЕСТА (`fields/visitorFacts.ts`).
// Типы ниже выведены из тех же констант, что и объявления полей, поэтому
// переименование поля ломает СБОРКУ, а не тишину в рантайме. Раньше имена
// полей факта (`factKey`, `value`, `source`, `verifiedAt`) были написаны руками
// и здесь, и в коллекции, и в модуле профиля — разъезд был молчаливым:
// вопрос пропадал из профиля, значение открывалось пустым, а подпись
// «подтверждено» превращалась в «по вашим данным» (промт КАРМАНА #1211).
//
// ТРИ ПРАВИЛА, которые здесь и зафиксированы (план `docs/plans/profident-zhitelya.md`):
//
// 1. **Факт без `source` не факт.** У каждого факта есть источник: `self`
//    (житель назвал сам), `doc:<ref>` (документ), `import:<ref>` (ведомство).
//    Запись без источника не используется и не показывается.
// 2. **Самопровозглашённый факт не даёт обещаний.** `source = self` ⇒
//    `verifiedAt = null` ⇒ в ответах он помечен «по вашим данным». Права из
//    фактов не выводятся — прав в пилоте нет вообще (это #387).
// 3. **Спросить один раз.** Набор вопросов закрытый и известный заранее:
//    посетитель заполняет недостающее один раз, и при следующем заходе мы
//    недостающее НЕ спрашиваем снова — иначе «один раз» превращается в «каждый
//    визит», и человек перестаёт отвечать.
//
// Закрытый набор — не «на всякий случай», а граница: ассистент Сарафана
// спрашивает сервис-владельца по конкретному вопросу, и он должен знать,
// какие вопросы вообще бывают. Новый факт = новая строка в реестре + миграция
// словаря у ассистента.

export const FACT_SOURCE_SELF = 'self'

/**
 * Источник и подтверждение факта — тип по ИМЕНАМ полей.
 *
 * ⚠️ Раньше тип был написан руками (`{ source?: …; verifiedAt?: … }`), то есть
 * читающий код (`fact.source`, `fact.verifiedAt`) ссылался на имена полей,
 * которые никто не проверял: переименуй поле в коллекции — и подпись молча
 * превратится в «источник не указан» вместо «по вашим данным». Теперь тип
 * выведен из тех же констант, что и объявления полей.
 */
export type VisitorFactSource = {
  [VISITOR_FACT_SOURCE_FIELD]?: string | null
  [VISITOR_FACT_VERIFIED_AT_FIELD]?: string | null
}

export type FactKey = 'benefit_category' | 'children_count'

/**
 * Тело запроса «записать факт» — контракт маршрута `/api/profile/facts`.
 *
 * ⚠️ ЭТО НЕ ПОЛЯ КОЛЛЕКЦИИ. Тело ответа и тело запроса говорят о «ключе» и
 * «значении» (`key`, `value`), а строка в базе — о полях `factKey` и `value`.
 * Слова совпадают, контракты — разные: тело запроса живёт на границе HTTP, и
 * его нельзя переименовать вместе с полем коллекции.
 *
 * Типы живут здесь, рядом с контрактом факта, а не в модуле профиля: иначе
 * имя `value` из тела запроса оказывалось бы в том же файле, что и имя поля
 * коллекции, — и сторож «имя поля руками не пишется» не мог бы их различить
 * (ровно тот случай, что развёл раунд #1211 с `esaSub` и `sub`).
 */
export type FactInput = { key: string; value: unknown }

/** Ответ записи факта: ключ вопроса и значение, которое записали. */
export type FactWriteResult =
  | { ok: true; key: FactKey; value: string }
  | { ok: false; error: string }

/**
 * Успешный ответ записи — собирается здесь, рядом с контрактом.
 *
 * ⚠️ ПОЧЕМУ НЕ В МОДУЛЕ ПРОФИЛЯ. Сборка ответа — это тоже «написание имени
 * руками»: литерал `value` в теле объекта жил в `lib/profile.ts`, рядом с
 * именем поля коллекции, и сторож «имя поля руками не пишется» не мог их
 * различить. Здесь контракт ответа и его сборка стоят рядом — как объявление
 * поля и его имя.
 */
export const factWriteOk = (key: FactKey, value: string): FactWriteResult => ({
  ok: true,
  key,
  value,
})

export type FactType = 'choice' | 'number'

export type FactOption = { value: string; label: string }

export type FactSpec = {
  key: FactKey
  /** Вопрос в формулировке «как его задают жителю». */
  label: string
  type: FactType
  options?: FactOption[]
  min?: number
  max?: number
  /** Подсказка под полем: зачем это спрашивают. */
  hint: string
}

export const FACT_SPECS: Record<FactKey, FactSpec> = {
  benefit_category: {
    key: 'benefit_category',
    label: 'Есть ли у вас льготная категория?',
    type: 'choice',
    options: [
      { value: 'none', label: 'Нет' },
      { value: 'veteran', label: 'Ветеран' },
      { value: 'disability', label: 'Инвалидность' },
      { value: 'large_family', label: 'Многодетная семья' },
      { value: 'low_income', label: 'Малоимущий / нуждающийся' },
    ],
    hint: 'Отвечаем по-разному, поэтому и спрашиваем. Это пока ваше заявление, не подтверждение.',
  },
  children_count: {
    key: 'children_count',
    label: 'Сколько у вас детей до 18 лет?',
    type: 'number',
    min: 0,
    max: 20,
    hint: 'Чтобы предложить то, что семье, а не всем подряд.',
  },
}

export const FACT_KEYS: FactKey[] = Object.keys(FACT_SPECS) as FactKey[]

export const isFactKey = (raw: unknown): raw is FactKey =>
  typeof raw === 'string' && Object.prototype.hasOwnProperty.call(FACT_SPECS, raw)

export type FactValueCheck = { ok: true; value: string } | { ok: false; error: string }

/**
 * Проверка значения по типу факта. Закрытый список значений для choice —
 * не «на ваше усмотрение»: ассистент должен уметь отвечать по факту, а
 * свободный текст нечем превратить в ответ.
 */
export const validateFactValue = (key: FactKey, value: unknown): FactValueCheck => {
  const spec = FACT_SPECS[key]
  if (!spec) return { ok: false, error: 'неизвестный факт' }

  if (spec.type === 'choice') {
    if (typeof value !== 'string' || !value) {
      return { ok: false, error: 'выберите вариант из списка' }
    }
    const allowed = spec.options ?? []
    if (!allowed.some((o) => o.value === value)) {
      return { ok: false, error: 'значение не из списка' }
    }
    return { ok: true, value }
  }

  if (typeof value !== 'string' && typeof value !== 'number') {
    return { ok: false, error: 'ожидалось число' }
  }
  const raw = String(value).trim()
  if (!/^\d+$/.test(raw)) return { ok: false, error: 'ожидалось целое число' }
  const n = Number(raw)
  if (spec.min !== undefined && n < spec.min) {
    return { ok: false, error: `минимум ${spec.min}` }
  }
  if (spec.max !== undefined && n > spec.max) {
    return { ok: false, error: `максимум ${spec.max}` }
  }
  return { ok: true, value: raw }
}

/** Человекочитаемое значение факта (для показа в профиле и в ответе ассистента). */
export const factValueLabel = (key: FactKey, value: string): string => {
  const spec = FACT_SPECS[key]
  if (!spec) return value
  if (spec.type === 'choice') {
    return spec.options?.find((o) => o.value === value)?.label ?? value
  }
  return value
}

/**
 * Помечается ли факт как подтверждённый. Подтвердить может только источник
 * (документ, ведомство) — то есть НЕ сам житель. Пока источник не подтвердил,
 * факт остаётся «по вашим данным».
 */
export const factIsVerified = (fact: VisitorFactSource): boolean =>
  Boolean(fact.verifiedAt) && Boolean(fact.source) && fact.source !== FACT_SOURCE_SELF

/** Подпись под фактом в интерфейсе: «по вашим данным» / «подтверждено». */
export const factProvenanceLabel = (fact: VisitorFactSource): string => {
  if (factIsVerified(fact)) return 'подтверждено'
  if (fact.source === FACT_SOURCE_SELF) return 'по вашим данным'
  return 'источник не указан'
}

/**
 * Какие вопросы ещё не заданы. Ровно этот список показывается в форме при
 * первом заходе; всё, что уже есть, — не переспрашивается (правило 3).
 *
 * ⚠️ ВХОД — ЭТО КЛЮЧИ ВОПРОСОВ, А НЕ СТРОКИ БАЗЫ (промт КАРМАНА #1211, хвост
 * раунда). Раньше параметр был описан как `{ factKey: string }[]` — то есть
 * строками коллекции `visitor-facts`. Отсюда в слой вида (`ProfileFacts.tsx`)
 * утекало имя поля коллекции: компоненту приходилось собирать из своего вида
 * объект, похожий на строку базы, — только чтобы удовлетворить подпись.
 *
 * Теперь функция говорит о вопросах, а не о строках: слой вида отдаёт свои
 * ключи как есть, и имя поля коллекции в нём не встречается вовсе.
 */
export const missingFactKeys = (existing: { key: string }[]): FactKey[] => {
  const have = new Set(existing.map((f) => f.key))
  return FACT_KEYS.filter((k) => !have.has(k))
}
