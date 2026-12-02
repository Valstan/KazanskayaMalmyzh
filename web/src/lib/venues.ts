// Площадки праздника на /map: порядок событий внутри площадки и подбор
// пиктограммы по названию площадки (спека редизайна design/inbox/19июля2026,
// §3 «Пиктограммы площадок» — восемь знаков).

import { formatTimeRange, parseDateMs } from './datetime'

export type VenueItem = {
  title: string
  /** Начало, ms since epoch */
  start: number
  /** Окончание, ms since epoch; null — точечное событие без длительности */
  end: number | null
}

// Внутри площадки события с одинаковым startDate шли в произвольном порядке
// (в парке «09:00–15:00 Этнопарк» стоял перед «09:00 Город мастеров»).
// Правило: раньше начало → раньше; при равном начале точечное событие
// (открытие, старт) идёт перед длящимся, короткое — перед долгим; остаток —
// по названию, чтобы порядок был устойчив между рендерами.
export function compareVenueItems(a: VenueItem, b: VenueItem): number {
  if (a.start !== b.start) return a.start - b.start
  if ((a.end === null) !== (b.end === null)) return a.end === null ? -1 : 1
  if (a.end !== null && b.end !== null && a.end !== b.end) return a.end - b.end
  return a.title.localeCompare(b.title, 'ru')
}

export type VenueIconKey =
  | 'park'
  | 'streets'
  | 'stadium'
  | 'pavilion'
  | 'stage'
  | 'trade'
  | 'ethno'
  | 'culture'

// Подбор знака по названию площадки из афиши. Порядок правил важен: «площадка
// в парке» — беседка, а не парк; «сцена в парке» — сцена. Ничего не подошло →
// null, площадка рендерится без пиктограммы.
const RULES: { key: VenueIconKey; test: RegExp }[] = [
  { key: 'stage', test: /сцен|эстрад/i },
  { key: 'culture', test: /рцкд|дом[ае]? культуры|центр культуры/i },
  // «ДК» (дом культуры) — отдельным правилом, и границу слова задаём сами.
  //
  // ⚠️ БЫЛО `дк\b`, и это правило НИКОГДА не срабатывало на живом названии:
  // `\b` в JS — граница по ASCII-«слову» ([A-Za-z0-9_]), кириллица в `\w` не
  // входит, поэтому после «дк» требовалась ASCII-буква или цифра. Замер:
  // «ДК» → null, «ДК им. Пушкина» → null, зато «дк2» → culture. Знак дома
  // культуры не показывался никогда, а показывался на мусоре вида «дк2».
  //
  // Границы здесь — по строчной букве (`\p{Ll}`): «дк» не должно быть хвостом
  // слова («подк» — не дом культуры), а прописная слева («РДК», «ОДК») —
  // это сокращение, и оно знак получает. Проверка строчных букв намеренно БЕЗ
  // флага `i`: с `i` он расширяет `\p{Ll}` до всех букв (проверено в Node),
  // и граница перестала бы работать. Поэтому «дк» записано классами букв.
  { key: 'culture', test: /(?<!\p{Ll})[дД][кК](?!\p{Ll})/u },
  { key: 'stadium', test: /стадион/i },
  { key: 'ethno', test: /этно|подворь/i },
  { key: 'trade', test: /торгов|ряд|ярмарочн|лавк/i },
  { key: 'pavilion', test: /площадк.*парк|беседк|ротонд/i },
  { key: 'park', test: /парк|сквер/i },
  { key: 'streets', test: /улиц|центр города|площадь/i },
]

export function venueIconFor(name: string): VenueIconKey | null {
  for (const rule of RULES) if (rule.test.test(name)) return rule.key
  return null
}

// ── Группировка афиши по площадкам ──────────────────────────────────────────

/** Событие афиши — те поля, что нужны для группировки по площадкам. */
export type VenueEvent = {
  title: string
  startDate: string
  endDate?: string | null
  /** Площадка / сцена — по контракту поля это ИМЯ площадки. */
  venue?: string | null
  /** Место проведения — «где именно» (адрес, ориентир). */
  location?: string | null
}

export type VenueGroup = { name: string; icon: VenueIconKey | null; items: (VenueItem & { time: string })[] }

/**
 * Имя площадки события.
 *
 * Площадка — это поле `venue` («Площадка / сцена … Группирует программу по
 * площадкам» — так поле описано в админке). `location` («Место проведения») — про
 * другое: это адрес или ориентир («где именно»), и он в название площадки не
 * годится: по адресу не подобрать пиктограмму, а решение владельца «адреса не
 * указываем сознательно» (PENDING, карта праздника) их на публичной странице и
 * не показывает.
 *
 * ⚠️ БЫЛО: `location || venue` — то есть первым бралось «Место проведения».
 * Это противоречило и контракту поля, и трём другим местам проекта: `lib/seo.ts`
 * берёт площадку из `venue`, `ProgramLive` показывает `venue` первым, пиктограммы
 * подбираются по названию площадки.
 *
 * Если площадка не заполнена — берём место проведения: прежнее поведение для
 * таких событий сохранено (иначе они выпали бы из карты совсем).
 */
export const venueNameOf = (event: { venue?: string | null; location?: string | null }): string =>
  (event.venue ?? '').trim() || (event.location ?? '').trim()

/**
 * Строка «где» для показа в тексте: площадка и, если она есть, место проведения.
 *
 * ⚠️ Это ПРАВИЛО ПОКАЗА, а не ключ группировки. На карте площадка — заголовок
 * группы (`venueNameOf`, без адреса), а в программе видно и площадку, и место
 * проведения. Правила разные по смыслу, но раньше каждое жило в своём файле
 * (здесь — группировка, в компоненте программы — строка «где»), и правка одного
 * не трогала второе. Теперь оба правила рядом, в одном модуле, и оба покрыты
 * тестом.
 */
export const venueLabelOf = (event: { venue?: string | null; location?: string | null }): string =>
  [...new Set([event.venue, event.location].filter(Boolean))].join(' · ')

/**
 * Площадки собираются из официальной афиши (опубликованные Events): группируем
 * по площадке, порядок групп — по времени первого события, события внутри
 * площадки — по compareVenueItems (равное начало: точечное перед длящимся).
 */
export function groupByVenue(events: VenueEvent[]): VenueGroup[] {
  const groups = new Map<string, VenueGroup>()
  for (const e of events) {
    const name = venueNameOf(e)
    if (!name) continue
    const start = parseDateMs(e.startDate)
    if (start === null) continue
    const end = parseDateMs(e.endDate)
    const time = formatTimeRange(start, end)
    if (!groups.has(name)) groups.set(name, { name, icon: venueIconFor(name), items: [] })
    groups.get(name)!.items.push({ time, title: e.title, start, end })
  }
  for (const g of groups.values()) g.items.sort(compareVenueItems)

  // ⚠️ ПОРЯДОК ГРУПП (разбор #549). Докстринг обещает «порядок групп — по
  // времени первого события», а код отдавал порядок ПЕРВОГО ПОЯВЛЕНИЯ
  // площадки во входном массиве: то есть правило жило в комментарии, а не в
  // коде. Для /map это совпадало (страница читает афишу с `sort: 'startDate'`),
  // но смена сортировки — и площадки поехали бы в произвольном порядке. Это
  // та же болезнь, что была внутри площадки (порядок зависел от ответа БД —
  // см. `compareVenueItems`).
  //
  // Сортируем по времени ПЕРВОГО события площадки (items отсортированы, значит
  // items[0] — самое раннее), при равенстве — по названию площадки, чтобы
  // порядок был устойчив между рендерами.
  const list = [...groups.values()]
  list.sort((a, b) => {
    const aStart = a.items[0]?.start ?? 0
    const bStart = b.items[0]?.start ?? 0
    if (aStart !== bStart) return aStart - bStart
    return a.name.localeCompare(b.name, 'ru')
  })
  return list
}
