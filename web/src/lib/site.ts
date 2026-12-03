// Константы сайта. Все внешние URL — строго punycode (G133/G134).
import { calendarDateExists } from './datetime'

export const SITE_URL = process.env.NEXT_PUBLIC_SERVER_URL || 'http://localhost:3000'
// Префикс имени сессионной cookie админки. Payload соберёт из него
// `__Host-payload-token` и им же будет её читать.
//
// `__Host-` — не украшение имени, а инструкция браузеру: такую cookie он примет
// только от точного хоста, только по HTTPS, только с `Path=/` и запретит у неё
// атрибут `Domain`. Без префикса любой сосед по `вмалмыже.рф` вправе выставить
// cookie с `Domain=.вмалмыже.рф` и тем же именем, а при совпадении имён победит
// подброшенная (#285).
//
// Живёт здесь, а не строкой в payload.config, чтобы тест проверял ровно то
// значение, которое уедет в прод.
export const SESSION_COOKIE_PREFIX = '__Host-payload'

export const SITE_NAME = 'Ярмарка Казанская в Малмыже'

// ── Дата праздника ────────────────────────────────────────────────────────────
//
// ⚠️ БЫЛО: `FEST_DATE_ISO` + две ручные формы (`FEST_DATE_HUMAN`,
// `FEST_DATE_HUMAN_PREP`) + ЕЩЁ ДЕВЯТЬ копий даты по текстам сайта — `layout.tsx`
// (три), `program/page.tsx` (два), `map/page.tsx`, `llms.txt/route.ts`, `seo.ts`
// (два). Копии никто не обновлял: возврат праздника (правка `FEST_DATE_ISO`, см.
// `AGENTS.md` §Режим сайта) увёл бы одни тексты на новую дату, а другие остались бы
// со старой — и сайт показывал бы две разные даты праздника.
//
// Теперь `FEST_DATE_ISO` — единственный источник, остальные формы выводятся из
// него. Месяц и день недели берутся из таблиц, а не из `Intl`: результат не должен
// зависеть от локали машины (CI, бокс, ноутбук владельца — ICU везде один, но
// полагаться на это в текстах сайта незачем).
//
// Формат даты — тот же, что был: «25 июля 2026», «суббота, 25 июля 2026»,
// «в субботу, 25 июля 2026 года». Ничего в текстах не поменялось — изменилось
// только то, откуда берётся дата.

export const FEST_DATE_ISO = '2026-07-25'

/** Месяцы в родительном падеже — как в дате («25 июля»). */
const MONTHS_GENITIVE = [
  'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
  'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря',
]

/** Дни недели: именительный и винительный («в субботу»). */
const WEEKDAYS = [
  { nom: 'воскресенье', acc: 'воскресенье' },
  { nom: 'понедельник', acc: 'понедельник' },
  { nom: 'вторник', acc: 'вторник' },
  { nom: 'среда', acc: 'среду' },
  { nom: 'четверг', acc: 'четверг' },
  { nom: 'пятница', acc: 'пятницу' },
  { nom: 'суббота', acc: 'субботу' },
]

const capitalize = (value: string): string => value.charAt(0).toUpperCase() + value.slice(1)

type FestDate = { day: number; month: string; year: number; weekday: { nom: string; acc: string } }

/**
 * Разбор даты праздника из ISO — строгий.
 *
 * `2026-02-30` — это 2 марта, а не 30 февраля, и такая опечатка тихо разъехала бы
 * тексты сайта. Разбор возвращает пустоту, а не бросает исключение: `site.ts` читает
 * почти каждая страница, и опечатка в дате не должна ронять сайт целиком. Саму
 * опечатку ловит тест `site.test.ts` — до выкатки.
 *
 * Проверка существования даты — общая (`lib/datetime.ts` → `calendarDateExists`):
 * раньше та же проверка была написана здесь второй копией, а в приёмнике — третьей
 * (промт КАРМАНА #979).
 */
const parseFestDate = (iso: string): FestDate | null => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim())
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  if (!calendarDateExists(year, month, day)) return null
  const date = new Date(`${iso.trim()}T12:00:00Z`)
  const weekday = WEEKDAYS[date.getUTCDay()]
  if (!weekday) return null
  return { day, month: MONTHS_GENITIVE[month - 1], year, weekday }
}

const festDate = parseFestDate(FEST_DATE_ISO)

/** Год праздника: «2026». */
export const FEST_DATE_YEAR = festDate ? String(festDate.year) : FEST_DATE_ISO.slice(0, 4)
/** Дата без дня недели: «25 июля 2026». */
export const FEST_DATE_SHORT = festDate ? `${festDate.day} ${festDate.month} ${festDate.year}` : FEST_DATE_ISO
/** То же с «года»: «25 июля 2026 года». */
export const FEST_DATE_SHORT_YEAR = festDate ? `${festDate.day} ${festDate.month} ${festDate.year} года` : FEST_DATE_ISO
/** День недели в трёх формах: «суббота», «субботу», «Суббота». */
export const FEST_DATE_WEEKDAY = {
  nom: festDate ? festDate.weekday.nom : FEST_DATE_ISO,
  acc: festDate ? festDate.weekday.acc : FEST_DATE_ISO,
  cap: festDate ? capitalize(festDate.weekday.nom) : FEST_DATE_ISO,
}
/** Дата отдельной репликой: «суббота, 25 июля 2026». */
export const FEST_DATE_HUMAN = festDate ? `${festDate.weekday.nom}, ${FEST_DATE_SHORT}` : FEST_DATE_ISO
/** Дата внутри фразы: «в субботу, 25 июля 2026 года». */
export const FEST_DATE_HUMAN_PREP = festDate ? `в ${festDate.weekday.acc}, ${FEST_DATE_SHORT_YEAR}` : FEST_DATE_ISO
/**
 * Год СЛЕДУЮЩЕГО праздника — «2027».
 *
 * ⚠️ БЫЛО: этот год был написан литералом в восемнадцати местах — тексты
 * главной, шапки, страницы о приватности, форма подписки, письмо и его тема,
 * подтверждение, описание коллекции в админке, объявление об отмене. Копии
 * разъезжаются: чтобы поменять год, надо найти ВСЕ места, а забытое место
 * печатает старый год — и на сайте появляются два разных года («ждём 2027 год»
 * и «Лето 2026 — в планы»).
 *
 * Теперь год — следствие даты праздника: следующий после текущего. Тексты берут
 * его отсюда, а сторож (`site.test.ts`) не даёт литералу вернуться.
 *
 * ⚠️ Один случай, когда следствие не подходит: праздник пропускает год (следующий
 * — 2028, а не 2027). Тогда год задаётся здесь вручную — это решение
 * владельца, а не арифметика от даты (пункт в `docs/PENDING_FOLLOWUPS.md`).
 */
export const NEXT_FEST_YEAR = String(Number(FEST_DATE_YEAR) + 1)

export const FEST_THEME = '«Мы Вятские — люди хватские!»'

// Отмена праздника (объявлено 24.07.2026, новая дата не назначена). Один флаг на
// весь сайт: гасит обратный отсчёт на главной и live-режим программы, переводит
// JSON-LD в EventCancelled, включает объявление в шапке. Назначат новую дату —
// правим FEST_DATE_* и ставим false, остальное подтянется само.
// Тип boolean задан явно: иначе TS сузит константу до литерала `true` и ветки
// «праздник в силе» станут для него мёртвым кодом (Countdown, live-режим).
export const FEST_CANCELLED: boolean = true
export const FEST_CANCEL_TITLE = `Смотрим вперёд — к ${NEXT_FEST_YEAR} году`
// Дата и год в текстах отмены — из FEST_DATE_ISO, а не литералом: иначе при
// возврате праздника объявление об отмене осталось бы с датой прошлого года.
export const FEST_CANCEL_LEAD = `Ярмарка Казанская, запланированная на ${FEST_DATE_SHORT_YEAR}, не состоится.`
export const FEST_CANCEL_NOTE = `Праздник ${FEST_DATE_YEAR} года не будет перенесён; ждём новостей о Ярмарке ${NEXT_FEST_YEAR} года.`
export const FEST_CANCEL_ANNOUNCED = '24 июля 2026'

// Каталог сервисов Малмыжа (единая точка входа экосистемы, директива brain от
// 2026-07-26). Домен вход.вмалмыже.рф — только в punycode (G133/G134).
export const SERVICES_CATALOG_URL = 'https://xn--b1ae3a1a.xn--80adkdyec4j.xn--p1ai/services'

// ── Телефоны оргкомитета — один источник ─────────────────────────────────────
//
// ⚠️ ПОЧЕМУ ОТДЕЛЬНЫЙ БЛОК (промт КАРМАНА #905). Телефоны были написаны в
// ЧЕТЫРЁХ местах: подвал сайта, ответ FAQ на `/program`, машинный `/llms.txt`
// и летопись годов. Правка одной копии оставляла три другие со старым
// номером — а это тот контакт, по которому до владельца дозвониться.
//
// Подпись — с неразрывным дефисом (U+2011): так она выглядит на сайте, в
// подвале и в FAQ. Для ТЕКСТОВЫХ файлов (`llms.txt` — машинный, летопись —
// человекочитаемый) раньше был обычный дефис, и он остаётся: `phoneLabelAscii`
// переводит подпись в обычный дефис, то есть вывод всех четырёх мест
// остаётся ПОБАЙТНО прежним.
export const ORG_PHONE_CARNIVAL = { label: '(83347) 2‑22‑28', tel: '+78334722228' }
export const ORG_PHONE_TRADE = { label: '(83347) 2‑28‑83', tel: '+78334722883' }

/** Телефоны оргкомитета в порядке показа. */
export const ORG_PHONES = [ORG_PHONE_CARNIVAL, ORG_PHONE_TRADE]

/** Подпись телефона обычным дефисом — для текстов, которые читает машина. */
export const phoneLabelAscii = (label: string): string => label.replace(/‑/g, '-')

// Ежегодные темы карнавала переехали в lib/years.ts (летопись с абзацами,
// фото и источниками — данные /years и /years/<год>).
