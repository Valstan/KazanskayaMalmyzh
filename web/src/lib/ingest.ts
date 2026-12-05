import { randomBytes, timingSafeEqual } from 'crypto'

// Только тип: рантайма не добавляет, файл по-прежнему проверяется тестами без БД.
import type { Where } from 'payload'

import { isUniqueViolation } from './dbErrors'
import { calendarDateExists } from './datetime'
import { errorAsIs } from './errors'
import { isPublishedStatus, PUBLISHED_STATUS } from './publishedWhere'
import { PUBLISHED_AT_FIELD } from '../fields/publishedAt'
import {
  POST_SOURCE_GROUP_FIELD,
  POST_SOURCE_URL_FIELD,
  POST_SOURCE_VK_POST_ID_FIELD,
  postSourceVkPostIdWhere,
} from '../fields/postSource'
import { RUBRIC_VALUES, type Rubric } from './rubrics'

// Чистая логика приёмника ВК-конвейера, вынесенная из route.ts, чтобы её можно
// было проверить тестами без БД и HTTP. Харвест вМалмыже (их два бага 03.08
// проехали через зелёные lint и typecheck: `draft: false` не публикует —
// состояние берётся из `_status`; флаг publish принимался у любого держателя
// ключа доставки). Ни один не выражается типами — ловится только поведением.

/**
 * Ключи тела запроса приёмника — контракт с конвейером Сарафана.
 *
 * ⚠️ ЭТО НЕ ИМЕНА ПОЛЕЙ. Одноимённые ключи тела — ВНЕШНИЙ контракт (их ждёт
 * конвейер, и мы их не трогаем), а имя поля коллекции — контракт наш (владелец
 * — `fields/postSource.ts`). Смешивать два контракта в одном модуле нельзя:
 * переименование поля коллекции не должно ломать приём, а переименование ключа
 * тела — не должно менять коллекцию.
 *
 * Раньше ключи тела и имена полей были написаны руками в одном и том же файле,
 * и отличить их можно было только по тому, что попадало в тело запроса, а что —
 * в запись базы (промт КАРМАНА #1239).
 */
export const INGEST_BODY_VK_POST_ID_KEY = 'vkPostId'

/** Ключ тела запроса «ссылка на оригинал» — внешний контракт приёмника. */
export const INGEST_BODY_SOURCE_URL_KEY = 'sourceUrl'

/**
 * Строка из тела запроса — обрезанные края; не строка — пусто.
 *
 * Правило одно на строковые ключи тела: раньше оно было написано руками по
 * одному разу на ключ (`typeof body.x === 'string' ? body.x.trim() : ''`) — в
 * маршруте приёмника.
 */
export const bodyText = (body: Record<string, unknown>, key: string): string => {
  const value = body[key]
  return typeof value === 'string' ? value.trim() : ''
}

export type LexNode = { [k: string]: unknown; type: string; version: number }

const MAX_VIDEOS = 5

// Рубрики — из общего источника (`lib/rubrics.ts`): раньше список был написан
// здесь руками, а в коллекции новостей — вторым списком, и приёмник отвергал
// рубрику, добавленную в админке (разбор #905).
//
// ⚠️ БЕЗ ВТОРОГО ИМЕНИ (промт КАРМАНА #1145). Отсюда ещё экспортировалось
// `RUBRICS = RUBRIC_VALUES`, то есть один и тот же список рубрик жил под
// ДВУМЯ именами в ДВУХ модулях: в `lib/rubrics.ts` это объекты
// `{value, label}`, а здесь — голые значения. Имя `RUBRICS` значило разное в
// зависимости от пути импорта, и правило «рубрики — один источник» держалось
// только на словах. Теперь `RUBRICS` — это ровно список из `lib/rubrics.ts`,
// а приёмник берёт значения (`RUBRIC_VALUES`) оттуда же.

const textNode = (text: string): LexNode => ({
  type: 'text',
  detail: 0,
  format: 0,
  mode: 'normal',
  style: '',
  text,
  version: 1,
})

const paragraph = (children: LexNode[]): LexNode => ({
  type: 'paragraph',
  direction: null,
  format: '' as const,
  indent: 0,
  version: 1,
  children,
})

// Ссылка на плеер ВК: узел `link` — RichText рендерит его iframe-плеером,
// если URL распознаётся как видео ВКонтакте. Видео не перекладываем (без
// тяжёлых файлов у нас — решение владельца 05.08 для вМалмыже, у нас так же).
//
// ⚠️ Заголовок приводим к строке ЗДЕСЬ, а не полагаемся на тип: `title?.trim()`
// на не-строке бросает TypeError (у числа нет `trim`), и падение пришлось бы
// уже при сборке документа поста — то есть после того, как картинки уже
// переложены в медиатеку. Тип здесь — проверка, а не обещание: значение
// приходит из тела запроса (см. `normalizeVideos`).
const videoTitle = (title: unknown): string => (typeof title === 'string' ? title.trim() : '')

const videoParagraph = (url: string, title?: string): LexNode =>
  paragraph([
    textNode('🎬 Видео: '),
    {
      type: 'link',
      direction: null,
      format: '' as const,
      indent: 0,
      version: 3,
      fields: { url, newTab: true, linkType: 'custom' },
      children: [textNode(videoTitle(title) || 'смотреть во ВКонтакте')],
    },
  ])

// Картинка внутри текста: узел `upload` (схема Payload 3, version 3) —
// ссылается на media-документ, куда приёмник переложил файл из ВК (G230).
const imageNode = (mediaId: number): LexNode => ({
  type: 'upload',
  version: 3,
  format: '' as const,
  id: randomBytes(12).toString('hex'),
  fields: {},
  relationTo: 'media' as const,
  value: mediaId,
})

// Текст + видео + картинки → минимальный lexical richText. Картинки не копятся
// в хвосте, а расставляются между абзацами равномерно; первое медиа — обложка,
// она выводится шапкой поста и в текст не дублируется.
export const buildContent = (text: string, videos: { url: string; title?: string }[], mediaIds: number[] = []) => {
  const paragraphs: LexNode[] = text
    .split(/\r?\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => paragraph([textNode(line)]))

  const inlineMedia = mediaIds.slice(1)
  const imagesByPos = new Map<number, LexNode[]>()
  if (paragraphs.length && inlineMedia.length) {
    inlineMedia.forEach((id, j) => {
      const pos = Math.min(
        Math.max(Math.ceil(((j + 1) * paragraphs.length) / (inlineMedia.length + 1)) - 1, 0),
        paragraphs.length - 1,
      )
      const bucket = imagesByPos.get(pos) ?? []
      bucket.push(imageNode(id))
      imagesByPos.set(pos, bucket)
    })
  }

  const children: LexNode[] = []
  paragraphs.forEach((p, i) => {
    children.push(p)
    const images = imagesByPos.get(i)
    if (images) children.push(...images)
  })
  for (const video of videos) children.push(videoParagraph(video.url, video.title))

  return {
    root: {
      type: 'root',
      direction: null,
      format: '' as const,
      indent: 0,
      version: 1,
      children,
    },
  }
}

export type IncomingVideo = string | { url: string; title?: string }

export const normalizeVideos = (raw: unknown, warnings: string[]): { url: string; title?: string }[] => {
  if (!Array.isArray(raw)) return []
  const videos: { url: string; title?: string }[] = []
  for (const [index, item] of (raw as IncomingVideo[]).entries()) {
    if (videos.length >= MAX_VIDEOS) {
      warnings.push(`videos truncated to ${MAX_VIDEOS}`)
      break
    }
    const url = typeof item === 'string' ? item : item?.url
    if (!url || !/^https?:\/\//i.test(url)) {
      warnings.push(`video ${index}: invalid url`)
      continue
    }
    // ⚠️ Заголовок — только строка (промт КАРМАНА #920, замер 03.12).
    //
    // Значение приходит из тела запроса, то есть его задаёт конвейер, а тип
    // `IncomingVideo` его не проверяет. Раньше не-строка клалась как есть, и
    // падение случалось позже и в другом месте: `buildContent` → `videoParagraph`
    // → `title?.trim()` → `TypeError: title?.trim is not a function` (замерено:
    // `normalizeVideos([{url, title: 123}])` → `[{url, title: 123}]`, затем
    // `buildContent` падает). Отсюда — 500 конвейеру вместо принятого поста.
    //
    // Теперь не-строка — это «заголовка нет»: само видео остаётся (адрес
    // проверен), а в warnings уходит строка, по образцу «video N: invalid url».
    const rawTitle = typeof item === 'object' ? (item as { title?: unknown }).title : undefined
    if (rawTitle !== undefined && typeof rawTitle !== 'string') {
      warnings.push(`video ${index}: invalid title`)
    }
    const title = typeof rawTitle === 'string' ? rawTitle : undefined
    videos.push({ url, title })
  }
  return videos
}

// Рубрика от классификатора: неизвестный slug — не ошибка (черновик поправит
// редактор), но сигналим в ответе.
export const normalizeRubric = (raw: unknown, warnings: string[]): Rubric | undefined => {
  if (typeof raw !== 'string' || !raw.trim()) return undefined
  const value = raw.trim()
  if ((RUBRIC_VALUES as readonly string[]).includes(value)) return value as Rubric
  warnings.push(`unknown rubric: ${value}`)
  return undefined
}

/**
 * ISO-дата: «2026-07-25» или «2026-07-25T09:20:00+03:00».
 *
 * Месяц и день — одна или две цифры (конвейер шлёт и «2026-7-5»), после даты —
 * либо ничего, либо время с разделителем «T» или пробелом.
 */
const ISO_DATE = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ]|$)/

/**
 * Имя месяца в строке («Jul 25 26»).
 *
 * Если месяц назван словом, то числовые токены строки — это день и год (и
 * время), а месяц отдельным числом в строке не назван.
 */
const MONTH_NAME = /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i

/** Числовая запись даты в разборе: год, месяц (1–12), день. */
type DateParts = { year: number; month: number; day: number }

/**
 * Год, день и месяц названы в строке — и месяц это ОТДЕЛЬНОЕ число.
 *
 * ⚠️ РОЛИ, А НЕ СОВПАДЕНИЯ ЧИСЕЛ (промт КАРМАНА #1145). Правило было:
 * «в строке есть число года и число дня». Год искался как число, равное
 * году разбора, — вместе с двузначной записью (`год % 100`), и это было
 * ложное срабатывание: когда года в строке нет, V8 подставляет 2001 год, а
 * `2001 % 100 === 1` — это ровно число января. Поэтому «годом» оказывалось
 * число МЕСЯЦА, и дата БЕЗ года («1.5» → 5 января, год не назван) проходила
 * как дата с годом и уезжала в бату как 5 января 2001 года.
 *
 * Теперь число получает роль целиком: месяц, день и год — это РАЗНЫЕ числа
 * строки, и число года не может быть тем же числом, что и месяц. Если месяц
 * назван словом («Jul 25 26»), числа строки — это день и год.
 *
 * ⚠️ И МЕСЯЦ ТЕПЕРЬ ОБЯЗАТЕЛЕН — иначе несуществующая календарная дата проходила
 * (промт КАРМАНА #1397, замер 05.12). Проверка существования даты — общая
 * (`lib/datetime.ts` → `calendarDateExists`) — стояла ТОЛЬКО на ISO-записи
 * («2026-02-30» → отвергалось). В остальных записях её не было вовсе, а там
 * разбор V8 умеет **перекатить** дату в следующий месяц:
 *
 *   • «2/30/2026» → V8 читает «30 февраля» и отдаёт 2 марта 2026;
 *   • «2026/02/30» → то же самое.
 *
 * Дальше сдвиг был МОЛЧАЛИВЫМ: разбор дал 2 марта, а правило «год и день
 * названы в строке» нашло в строке «2» (это месяц по замыслу!) как день и
 * «2026» как год — то есть год с днём названы, а месяц не назчен НИ СЛОВОМ,
 * НИ ЧИСЛОМ, и правило этого не замечало. Пост принимался, дата уезжала в бату
 * сдвинутой на два дня, а конвейер получал 201 без единого предупреждения —
 * ровно тот класс, что закрывали для ISO-записи в #935.
 *
 * Теперь месяц назван ОБЯЗАТЕЛЬНО: либо словом («Jul 25 26»), либо числом
 * строки, и это число — отдельное от дня и года. После переката месяц в
 * строке не назван (в «2/30/2026» после переката это март, а «3» в строке
 * нет), поэтому такая дата отвергается.
 *
 * ⚠️ ЧТО ОСТАЛОСЬ ПРИНЯТЫМ. Ни одно значение, которое правило принимало раньше,
 * не перестало приниматься: «Jul 25 2026», «07/25/2026», «2026/07/25»,
 * «1.5.2026», «12/25/12», «1/5/01», «Jul 25 26», «Jan 1 01» — месяц в них
 * назван (словом или числом). Отвергается ровно одно новое: запись, в которой
 * месяц не назван вовсе, — а это и есть перекат V8.
 */
const namesYearAndDay = (numbers: number[], parts: DateParts, monthByWord: boolean): boolean => {
  const dayIndexes: number[] = []
  const monthIndexes: number[] = []
  const yearIndexes: number[] = []
  // Двузначный год («Jul 25 26») — тоже названный год.
  const twoDigitYear = parts.year % 100
  numbers.forEach((value, index) => {
    if (value === parts.day) dayIndexes.push(index)
    if (value === parts.month) monthIndexes.push(index)
    if (value === parts.year || value === twoDigitYear) yearIndexes.push(index)
  })
  for (const day of dayIndexes) {
    for (const year of yearIndexes) {
      if (day === year) continue
      // Месяц назван СЛОВОМ («Jul 25 26») — числа строки это день и год.
      if (monthByWord) return true
      // Месяц назван ЧИСЛОМ — и это отдельное число, не день и не год.
      // Месяц не наззан ни словом, ни числом → дата не названа вовсе.
      if (monthIndexes.some((month) => month !== day && month !== year)) return true
    }
  }
  return false
}

/**
 * Дата из тела запроса — в коллекцию `posts`, поля `date` и `publishedAt`.
 *
 * ⚠️ Раньше эти два поля не проверялись вообще: `vkPostId`, `sourceUrl` и
 * `title` приёмник проверял, а даты клал как есть. Мусорная строка (`date:
 * "вчера"`) доходила до поля типа `date`, проверка поля её отвергала — и весь
 * приём падал с 500 без внятного ответа конвейеру.
 *
 * Значение НЕ переписывается: принятая дата уходит в бату той же строкой, что
 * прислали (иначе дата-only строка сдвинулась бы на сутки при разборе по
 * часовому поясу).
 *
 * ⚠️ ЧТО ЕЩЁ ПРОВЕРЯЕТСЯ (промт КАРМАНА #935, замер 03.12). Правило было
 * «отвергается только то, что не разбирается как дата» — но «разбирается» у
 * JavaScript шире, чем календарь:
 *
 *   • «2026-02-30» → 2 марта (несуществующая дата, молча сдвинутая на 2 дня);
 *   • «2026»      → 1 января (год без дня — не дата);
 *   • «0»         → 31 декабря 1999 (мусор, разобранный как «час» в зоне
 *     UTC−3 — такое умеет и V8).
 *
 * Всё это принималось, молча уезжало в базу и возвращало конвейеру 201 без
 * предупреждения. Теперь дата — это дата: календарная (по ISO — строго, с
 * проверкой существования; в другой записи — год И день), а не «что умеет
 * разобрать new Date». Отвергнутое значение уходит в `warnings` тем же
 * текстом, что и прежний мусор («date ignored: unparsable value»), то есть
 * пост принимается БЕЗ даты — как и задумано этой веткой.
 *
 * ⚠️ Проверка существования даты — общая (`lib/datetime.ts` →
 * `calendarDateExists`, промт КАРМАНА #979). Раньше та же проверка стояла
 * здесь второй копией, а в `lib/site.ts` → `parseFestDate` — третьей.
 */
export const normalizeDate = (raw: unknown): string | undefined => {
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  const parsed = new Date(trimmed)
  if (Number.isNaN(parsed.getTime())) return undefined

  const iso = ISO_DATE.exec(trimmed)
  if (iso) {
    const year = Number(iso[1])
    const month = Number(iso[2])
    const day = Number(iso[3])
    return calendarDateExists(year, month, day) ? trimmed : undefined
  }

  // Не ISO: год и день обязаны быть НАЗВАНЫ в самой строке.
  //
  // ⚠️ ПОЧЕМУ ИМЕННО «НАЗВАНЫ» (замер 03.12, промт КАРМАНА #1111). Правило
  // было: «в строке есть и год, и день», а код проверял только «числ не меньше
  // двух». Разница видна на значениях, где год или день в строке есть, а в
  // разборе — нет:
  //
  //   • «2026-07» → `new Date('2026-07')` = 2026-07-01. Год назван, а ДЕНЬ —
  //     нет: значение сводится к 1 июля и уезжает в базу сдвинутым, притом
  //     конвейер получает 201 без единого предупреждения (тот же класс, что
  //     чинили в #935: «дата уехала в базу сдвинутой, а конвейер не знает»);
  //   • «3.5» → `new Date('3.5')` = 2001-03-05. День назван, а ГОД — нет:
  //     значение сводится к 5 марта 2001 года.
  //
  // Проверка — по самой строке: год и день, к которым значение сводится,
  // должны встретиться в ней числами. Сравнение идёт и по местному времени,
  // и по UTC: дата без времени разбирается как полночь по местному, а
  // ISO-строка — как полночь по UTC, и на машине в другом поясе сдвинутый
  // день иначе не нашёлся бы.
  //
  // Два уточнения:
  //   • двузначный год («Jul 25 26») — тоже названный год;
  //   • год и день — РАЗНЫЕ числа строки: одно число не может называть и
  //     год, и день. Иначе «1» (разбирается как 1 января 2001 года) прошло
  //     бы как дата, хотя в строке назван только один компонент.
  //
  // ⚠️ И РОЛИ, А НЕ СОВПАДЕНИЯ ЗНАЧЕНИЙ (промт КАРМАНА #1145). Правило
  // «год и день — разные числа строки» проверялось совпадением ЗНАЧЕНИЙ: год
  // искался как число, равное году разбора, — вместе с двузначной формой
  // (`год % 100`). Но когда года в строке нет, V8 подставляет 2001 год, а
  // `2001 % 100 === 1` — это ровно число января. И «годом» оказывалось число
  // МЕСЯЦА:
  //
  //   • «1.5» → `new Date('1.5')` = 2001-01-05. В строке назван только день
  //     (5 января), а год подставлен разбором — и проверка считала, что год
  //     назван. Такое значение принималось и уезжало в бату как 5 января
  //     2001 года: тот же класс, что в #935 и #1111.
  //
  // Теперь число получает роль целиком (`namesYearAndDay`): месяц, день и
  // год — РАЗНЫЕ числа строки, а число года не может быть тем же числом, что
  // и месяц. Всё, что принималось раньше, принимается и теперь: «Jul 25 26»
  // (месяц назван словом), «12/25/12» (год и месяц — одно значение, но в
  // строке это разные числа), «1.5.2026», «07/25/2026», «2026/07/25».
  const numbers = (trimmed.match(/\d+/g) ?? []).map(Number)
  const monthByWord = MONTH_NAME.test(trimmed)
  // Сравнение — и по местному времени, и по UTC (см. выше).
  const local: DateParts = {
    year: parsed.getFullYear(),
    month: parsed.getMonth() + 1,
    day: parsed.getDate(),
  }
  const utc: DateParts = {
    year: parsed.getUTCFullYear(),
    month: parsed.getUTCMonth() + 1,
    day: parsed.getUTCDate(),
  }
  if (!namesYearAndDay(numbers, local, monthByWord) && !namesYearAndDay(numbers, utc, monthByWord)) {
    return undefined
  }
  return trimmed
}

// Constant-time сравнение секрета из заголовка с ожидаемым. Пустой env —
// «никого не пускать», а не «пускать всех».
export const secretMatches = (given: string, expected: string | undefined): boolean => {
  if (!expected) return false
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

/**
 * Ключ доставки из заголовков запроса: `X-Gateway-Key` ИЛИ `Authorization`.
 *
 * ⚠️ ПОЧЕМУ ОТДЕЛЬНАЯ ФУНКЦИЯ (замер 01.12, промт КАРМАНА #524). Заголовки
 * равнозначны по контракту маршрута («X-Gateway-Key (или Bearer)»), а читались
 * так: `headers.get('x-gateway-key') ?? …`. `??` срабатывает только на
 * `null`/`undefined`, а ПУСТОЙ заголовок — это `''`, то есть не `null`. Пустой
 * `X-Gateway-Key` перекрывал валидный `Authorization: Bearer …`, и запрос с
 * правильным ключом отвечал 401.
 *
 * Значение не подрезается и не переписывается: сравнение секрета — побайтовое
 * (`secretMatches`), и «ключ с пробелами» должен отвергаться так же, как
 * раньше. Меняется только ВЫБОР источника: пустой заголовок — это «источника
 * нет», а не «источник есть и пустой».
 */
export const gatewayKeyFromHeaders = (headers: {
  get: (name: string) => string | null
}): string => {
  const direct = headers.get('x-gateway-key')
  if (direct !== null && direct.trim() !== '') return direct
  const auth = headers.get('authorization')
  if (auth === null) return ''
  // Раньше: `headers.get('authorization')?.replace(/^Bearer\s+/i, '')` —
  // то есть «Bearer <ключ» даёт ключ, а голое значение тоже принимается.
  return auth.replace(/^Bearer\s+/i, '')
}

// Поиск уже принятого поста по ключу идемпотентности.
//
// ⚠️ Намеренно БЕЗ `draft: true`, и это не упущение, а класс G320. `find` с этим
// флагом читает таблицу версий, а не саму запись: у опубликованного поста, поверх
// которого лежит сохранённый черновик, `_status` придёт `draft`. Решение «не
// трогать опубликованное» приняло бы такой пост за черновик и затёрло бы правки,
// сделанные руками в админке после публикации. Нужен статус самой записи —
// значит, основная таблица.
export type ExistingPost = { id: number | string; _status?: string | null; rubric?: unknown }

// Минимум от payload, который нужен приёмнику: так логику можно проверить без БД.
export type PostFinder = {
  find: (args: {
    collection: 'posts'
    where: Where
    limit: number
  }) => Promise<{ docs: ExistingPost[] }>
}

export const findExistingPost = async (payload: PostFinder, postKey: string): Promise<ExistingPost | undefined> => {
  const res = await payload.find({
    collection: 'posts',
    // Отбор по ключу идемпотентности — из владельца (`fields/postSource.ts`):
    // путь `source.vkPostId` выводится из имени группы и имени поля, то есть
    // разойтись с объявлением коллекции он не может (промт КАРМАНА #1239).
    where: postSourceVkPostIdWhere(postKey),
    limit: 1,
  })
  return res.docs[0]
}

// Опубликованный пост приёмник не трогает: после публикации его правят руками,
// и повторная присылка того же vkPostId затёрла бы эти правки.
//
// ⚠️ ПРАВИЛО PUBLISHED — ИЗ ОБЩЕГО МЕСТА (промт КАРМАНА #1307, замер 05.12).
// Раньше здесь стояло `post._status === 'published'` — то есть ЗНАЧЕНИЕ статуса
// было написано руками, мимо владельца (`lib/publishedWhere.ts` →
// `PUBLISHED_STATUS`, `isPublishedStatus`). Правило published — граница «что
// видит посетитель», и оно жило в проекте в трёх формах: отбор (у владельца),
// проверка (здесь) и запись (здесь же, в теле поста).
//
// Чем это оплачено: разъезд по значению МОЛЧАЛИВЫЙ. Если бы значение в одном
// месте сменилось, а в другом осталось, то `isPublished` перестала бы узнавать
// опубликованный пост — и приёмник ЗАТЁР БЫ ПУБЛИКАЦИЮ вместе с правками
// редактора, молча и без ошибки. Теперь сравнение — тоже правило владельца.
//
// Поведение прежнее, побайтно: `post._status === 'published'`.
export const isPublished = (post: ExistingPost): boolean => isPublishedStatus(post._status)

// Тело документа для payload.create/update.
export type PostData = ReturnType<typeof buildPostData>

// Данные обновления существующего поста.
//   • рубрика принадлежит редактору: если она уже есть — не перезаписываем;
//   • без новых медиа обложку и галерею не трогаем (`undefined` в Payload —
//     это «оставить как есть», а `null` — «затереть»).
export const buildUpdateData = (
  data: PostData,
  post: ExistingPost,
  rubric: Rubric | undefined,
  mediaIds: number[],
): PostData => ({
  ...data,
  rubric: post.rubric ? undefined : rubric,
  ...(mediaIds.length ? {} : { cover: undefined, gallery: undefined }),
})

// Минимум от payload, который нужен записи поста: так гонку можно проверить
// тестом без БД (как `VisitorStore` в `lib/profile.ts`).
export type PostStore = {
  find: (args: { collection: 'posts'; where: Where; limit: number }) => Promise<{ docs: ExistingPost[] }>
  create: (args: { collection: 'posts'; data: PostData; draft: boolean }) => Promise<{ id: number | string }>
  update: (args: {
    collection: 'posts'
    id: number | string
    data: PostData
    draft: boolean
  }) => Promise<{ id: number | string }>
}

export type PostWriteOutcome =
  | { kind: 'created'; id: number | string }
  | { kind: 'updated'; id: number | string }
  /** Пост опубликован — приёмник его не трогает (см. `isPublished`). */
  | { kind: 'skipped'; id: number | string }

/**
 * Запись поста с защитой от гонки по ключу идемпотентности.
 *
 * ⚠️ ГОНКА. Ключ `source.vkPostId` уникален, а запись создаёт приёмник. Два
 * одинаковых запроса от конвейера (повтор доставки, ретрай после сети) могут
 * пройти проверку «есть ли такой пост» одновременно — тогда второй упрётся в
 * уникальный индекс. Раньше этот отказ уходил наружу: конвейер получал 500 и
 * ретраил, то есть успешная доставка выглядела как поломка. И переложенные
 * при этом файлы оставались в медиатеке без поста — мусор на диске.
 *
 * Отказ по уникальному индексу — это «уже есть», а не поломка: по контракту
 * приёмника повтор того же vkPostId не дублирует, а обновляет. Поэтому при
 * таком отказе перечитываем пост и идём тем же путём, что и при обычной
 * повторной доставке. Если поста нет — отказ не про уникальный индекс (упала
 * база), и его надо отдать наружу: молчать нельзя.
 */
export const writePost = async (
  store: PostStore,
  args: {
    existing: ExistingPost | undefined
    data: PostData
    publish: boolean
    rubric?: Rubric
    mediaIds: number[]
  },
): Promise<PostWriteOutcome> => {
  const { existing, data, publish, rubric, mediaIds } = args

  const update = async (post: ExistingPost): Promise<PostWriteOutcome> => {
    const updated = await store.update({
      collection: 'posts',
      id: post.id,
      data: buildUpdateData(data, post, rubric, mediaIds),
      draft: !publish,
    })
    return { kind: 'updated', id: updated.id }
  }

  if (existing) {
    if (isPublished(existing)) return { kind: 'skipped', id: existing.id }
    return update(existing)
  }

  try {
    const created = await store.create({ collection: 'posts', data, draft: !publish })
    return { kind: 'created', id: created.id }
  } catch (error) {
    if (!isUniqueViolation(error, 'posts')) throw error
    const raced = await findExistingPost(store, data.source.vkPostId).catch(() => undefined)
    if (!raced) throw error
    if (isPublished(raced)) return { kind: 'skipped', id: raced.id }
    return update(raced)
  }
}

// Минимум от payload для отката файлов: так откат можно проверить без БД.
export type MediaStore = {
  delete: (args: { collection: 'media'; id: number; overrideAccess: true }) => Promise<unknown>
}

/**
 * Откат переложенных файлов: медиа, созданные в ходе приёма, но не привязанные
 * к посту (пост не записался — или его создал параллельный запрос, а наш
 * черновик не понадобился). Payload при удалении media-документа убирает и файл
 * с диска, и его размеры.
 *
 * Откат не должен прятать исходную ошибку: неудачное удаление — предупреждение
 * в журнал, а не новая поломка.
 */
export const discardMedia = async (store: MediaStore, mediaIds: number[]): Promise<void> => {
  for (const id of mediaIds) {
    try {
      await store.delete({ collection: 'media', id, overrideAccess: true })
    } catch (error) {
      console.warn(
        '[ingest] медиа не удалено:',
        id,
        errorAsIs(error),
      )
    }
  }
}

export type PostDataInput = {
  title: string
  text: string
  /**
   * Ключ идемпотентности — ЗНАЧЕНИЕ, а не имя поля.
   *
   * ⚠️ Имя поля — `source.vkPostId` (владелец — `fields/postSource.ts`), а ключ
   * тела запроса — `vkPostId` (внешний контракт, `INGEST_BODY_VK_POST_ID_KEY`).
   * Здесь — третья вещь: значение, которое приёмник кладёт в поле. Пока имя
   * поля и имя переменной совпадали, литерал поля жил в коде вперемешку с
   * переменной, и сторож «имя поля руками не пишется» не мог отличить одно от
   * другого (промт КАРМАНА #1239).
   */
  postKey: string
  /** Ссылка на оригинал — значение (не имя поля `sourceUrl`). */
  originUrl: string
  publish: boolean
  videos: { url: string; title?: string }[]
  mediaIds: number[]
  date?: string
  publishedAt?: string
  rubric?: Rubric
}

// Тело документа для payload.create/update.
// ⚠️ `_status` — не украшение: при versions.drafts состояние берётся отсюда,
// аргумент `draft` сам по себе не публикует.
//
// ⚠️ Значение статуса — из общего места (`lib/publishedWhere.ts` →
// `PUBLISHED_STATUS`), а не руками (промт КАРМАНА #1307). Правило published
// должно быть одно на проект: запись статуса, проверка статуса и отбор
// опубликованного — три формы ОДНОГО правила. Раньше запись была руками, то
// есть приёмник мог записать статус, которого больше никто не узнаёт (типа
// молчаливый разъезд: пост создан, но лента его не показывает). Поведение
// прежнее, побайтно: `_status: 'published'`.
export const buildPostData = (input: PostDataInput) => ({
  ...(input.publish ? { _status: PUBLISHED_STATUS } : {}),
  title: input.title,
  // Даты проходят через `normalizeDate`: в коллекцию не попадает то, что не
  // разбирается как дата (иначе — 500 на записи вместо внятного отказа).
  date: normalizeDate(input.date),
  // Дата публикации = дата оригинала, если её прислали: иначе хук
  // populatePublishedAt проставит «сегодня», и старая новость выглядела бы свежей.
  //
  // ⚠️ Имя поля — из общего модуля (`fields/publishedAt.ts`): приёмник кладёт
  // в запись то же поле, которое объявлено в коллекции и по которому сортирует
  // лента (промт КАРМАНА #1161).
  [PUBLISHED_AT_FIELD]: normalizeDate(input[PUBLISHED_AT_FIELD]) ?? normalizeDate(input.date),
  rubric: input.rubric,
  content:
    input.text || input.videos.length || input.mediaIds.length
      ? buildContent(input.text, input.videos, input.mediaIds)
      : undefined,
  cover: input.mediaIds[0],
  gallery: input.mediaIds.length ? input.mediaIds : undefined,
  // Группа «Источник (ВК)» — имя группы и имена её полей из владельца
  // (`fields/postSource.ts`). Раньше тело записи писало `source: { vkPostId,
  // sourceUrl }` руками, и разъезд с объявлением коллекции был МОЛЧАЛИВЫМ:
  // неизвестную группу Payload тихо выбрасывает — ключ идемпотентности не
  // записался бы, и повторная доставка конвейера создала бы ДУБЛЬ поста.
  [POST_SOURCE_GROUP_FIELD]: {
    [POST_SOURCE_VK_POST_ID_FIELD]: input.postKey,
    [POST_SOURCE_URL_FIELD]: input.originUrl,
  },
})
