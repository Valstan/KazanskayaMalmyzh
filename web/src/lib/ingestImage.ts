import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'

// ── Скачивание картинки для приёмника ВК ──────────────────────────────────────
//
// ⚠️ ПОЧЕМУ ОТДЕЛЬНЫЙ МОДУЛЬ (разбор #498): адрес картинки приходит из ТЕЛА
// запроса, то есть его задаёт конвейер. Раньше приёмник брал адрес как есть и
// скачивал его без всякой проверки — сервер ходил по ЛЮБОМУ адресу из тела.
//
// Замерено на стенде 01.12 (живой сервер, настоящий ключ):
//
//   images: ["http://127.0.0.1:3101/robots.txt",  ← сам сайт
//            "http://127.0.0.1:5432/",             ← своя БД
//            "http://[::1]:3101/robots.txt"]        ← то же по IPv6
//   → warnings: ["image 0: not an image: text/plain",
//                 "image 1: fetch failed",
//                 "image 2: not an image: text/plain"]
//
// То есть сервер ДОСТУЧАЛСЯ до внутренней сети бокса: до своей БД на
// localhost:5432 и до себя на 127.0.0.1:3001 (а на боевом боксе — до всех
// соседей по 10.0.0.0/8 и до 169.254.169.254, где у хостера лежат метаданные
// инстанса). Это SSRF: «сервер ходит туда, куда скажет тело запроса».
//
// Теперь адрес проверяется ДО похода: имя хоста резолвится, и адрес во
// внутренней сети (loopback, частная, link-local, CGNAT, multicast, …) —
// отказ. Публичный CDN ВК проходит как раньше.
//
// ⚠️ ГРАНИЦА ЗАЩИТЫ (честно): между проверкой и самим соединением имя
// разрешается второй раз — теоретически возможен DNS-rebinding (подмена
// ответа между двумя резолвами). Полное закрытие требует пиннинга адреса в
// агенте соединения; здесь закрыт обычный случай «внутренний адрес указан
// прямо или через localhost», а не «вредоносный DNS».
//
// ⚠️ РЕДИРЕКТ — ТОЖЕ ПРОВЕРЯЕТСЯ (замер 01.12, промт КАРМАНА #507). Первая
// версия защиты (#498) проверяла только ПЕРВЫЙ адрес, а `fetch` редиректы
// следовал сам: один 302 с публичного адреса на внутренний обходил проверку
// целиком — замерено: тот же loopback-адрес, который `checkImageUrl` отвергает,
// через редирект был получен сервером, а байты приняты как картинка. Теперь
// редиректы идутся вручную, и каждый следующий адрес проверяется тем же
// правилом. Граница честно названа: DNS-rebinding между проверкой и соединением
// по-прежнему возможен (см. выше).
//
// Размер тоже проверяется по ходу чтения, а не только по заголовку: сервер
// без `content-length` (чанковая передача) отдаёт тело целиком, и прежняя
// проверка «объявленный размер ≤ 15 МБ» его не ловила — ограничение в 15 МБ
// защищало только от честного объявления размера.

/** Предел на файл картинки, байт. */
export const MAX_IMAGE_BYTES = 15 * 1024 * 1024

/** Таймаут на скачивание, мс. */
export const FETCH_TIMEOUT_MS = 20_000

/**
 * Сколько редиректов проходим. Пять — как у большинства HTTP-клиентов:
 * публичный CDN с цепочкой редиректов проходит, а «цепочка в обход проверки
 * адреса» упирается в потолок.
 */
export const MAX_REDIRECTS = 5

/** Коды, которые означают «иди по адресу из Location». */
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])

// ── Адреса, в которые ходить нельзя ───────────────────────────────────────────

const ipv4ToInt = (ip: string): number | null => {
  const parts = ip.split('.')
  if (parts.length !== 4) return null
  let value = 0
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null
    const n = Number(part)
    if (n > 255) return null
    value = (value * 256 + n) >>> 0
  }
  return value
}

/** [база, префикс] — адреса, куда не ходим. */
const IPV4_BLOCKED: [string, number][] = [
  ['0.0.0.0', 8], // «эта сеть»
  ['10.0.0.0', 8], // частная
  ['100.64.0.0', 10], // CGNAT (провайдерские сети)
  ['127.0.0.0', 8], // loopback — на боксе тут БД и сам сайт
  ['169.254.0.0', 16], // link-local, включая 169.254.169.254 (метаданные хостера)
  ['172.16.0.0', 12], // частная
  ['192.0.0.0', 24], // IETF
  ['192.168.0.0', 16], // частная
  ['198.18.0.0', 15], // benchmarks
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // оставленные, включая broadcast
]

export const isPrivateIpv4 = (ip: string): boolean => {
  const value = ipv4ToInt(ip)
  if (value === null) return true // не разобрали — считаем небезопасным
  return IPV4_BLOCKED.some(([base, prefix]) => {
    const baseValue = ipv4ToInt(base)
    if (baseValue === null) return false
    const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0
    return (value & mask) === (baseValue & mask)
  })
}

/**
 * Сколько групп даёт кусок: обычная группа — одна, IPv4-кусок (`a.b.c.d`) —
 * ДВЕ (верхние и нижние 16 бит вложенного адреса).
 *
 * ⚠️ Раньше число «пустых» групп считалось по КУСКАМ, а не по группам: кусок с
 * IPv4 даёт две группы, поэтому длина массива становилась девятью, разбор
 * проваливался, и адрес уходил в «не разобрали → считаем небезопасным».
 * Замерено 01.12: `::ffff:8.8.8.8` (публичный) отвергался как внутренний, и
 * ветки v4-mapped / NAT64, объявленные в коде, не срабатывали НИКОГДА.
 */
const groupCount = (parts: string[]): number =>
  parts.reduce((n, part) => n + (part.includes('.') ? 2 : 1), 0)

/** Разложение IPv6 на восемь групп; null — не разобрали. */
const expandIpv6 = (ip: string): number[] | null => {
  const halves = ip.split('::')
  if (halves.length > 2) return null
  const head = halves[0] ? halves[0].split(':') : []
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : []
  const groups: number[] = []
  const push = (raw: string): boolean => {
    if (raw.includes('.')) {
      const v4 = ipv4ToInt(raw)
      if (v4 === null) return false
      groups.push((v4 >>> 16) & 0xffff, v4 & 0xffff)
      return true
    }
    if (!/^[0-9a-fA-F]{1,4}$/.test(raw)) return false
    groups.push(Number.parseInt(raw, 16))
    return true
  }
  for (const g of head) if (!push(g)) return null
  if (halves.length === 1) return groups.length === 8 ? groups : null
  const zeros = 8 - groupCount(head) - groupCount(tail)
  if (zeros < 0) return null
  for (let i = 0; i < zeros; i++) groups.push(0)
  for (const g of tail) if (!push(g)) return null
  return groups.length === 8 ? groups : null
}

/** Вложенный IPv4 из двух последних групп (v4-mapped и NAT64). */
const embeddedIpv4 = (g: number[]): string =>
  `${(g[6] >>> 8) & 0xff}.${g[6] & 0xff}.${(g[7] >>> 8) & 0xff}.${g[7] & 0xff}`

export const isPrivateIpv6 = (ip: string): boolean => {
  const g = expandIpv6(ip)
  if (!g) return true
  const allZero = g.every((x) => x === 0)
  if (allZero) return true // :: — «неуказанный»
  if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return true // ::1 — loopback
  // IPv4-внутри (::ffff:a.b.c.d) и NAT64 (64:ff9b::/96) — смотрим на вложенный IPv4.
  const v4Mapped = g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff
  if (v4Mapped) return isPrivateIpv4(embeddedIpv4(g))
  if (g[0] === 0x0064 && g[1] === 0xff9b) {
    // 64:ff9b:1::/48 (RFC 8215) — локальный NAT64, вложенного IPv4 в нём нет.
    // Проверка идёт ДО общей ветки NAT64: иначе она перехватывала этот адрес
    // и ветка ниже была бы недостижимой.
    if (g[2] === 0x0001) return true
    return isPrivateIpv4(embeddedIpv4(g))
  }
  if ((g[0] & 0xfe00) === 0xfc00) return true // fc00::/7 — уникальные локальные
  if ((g[0] & 0xffc0) === 0xfe80) return true // fe80::/10 — link-local
  if ((g[0] & 0xff00) === 0xff00) return true // ff00::/8 — multicast
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true // 2001:db8::/32 — документация
  return false
}

/** Внутренний ли адрес (loopback, частная сеть, link-local, CGNAT, multicast). */
export const isPrivateAddress = (ip: string): boolean => {
  const kind = isIP(ip)
  if (kind === 4) return isPrivateIpv4(ip)
  if (kind === 6) return isPrivateIpv6(ip)
  return true // не IP — не разобрали, считаем небезопасным
}

/**
 * Публичный ли адрес назначения.
 *
 * `lookup` инжектится ради тестов (и ради проверки без сети): по умолчанию —
 * системный резолвер.
 */
export const resolveHostAddresses = async (
  hostname: string,
  lookupImpl: (host: string) => Promise<string[]> = async (host) => {
    const found = await lookup(host, { all: true })
    return found.map((entry) => entry.address)
  },
): Promise<string[]> => {
  // IPv6 в URL пишут в скобках: `[::1]` — имя хоста без них.
  const bare = hostname.startsWith('[') && hostname.endsWith(']') ? hostname.slice(1, -1) : hostname
  if (isIP(bare)) return [bare]
  return lookupImpl(bare)
}

/** Результат проверки адреса. */
export type UrlCheck =
  | { ok: true; url: URL }
  | { ok: false; error: string }

export type CheckOptions = {
  lookupImpl?: (host: string) => Promise<string[]>
}

/**
 * Адрес картинки пригоден для скачивания?
 *
 * Схема — http/https (как и раньше), имя хоста обязательно, и ни один
 * разрешённый адрес не должен быть внутренним.
 */
export const checkImageUrl = async (raw: unknown, opts: CheckOptions = {}): Promise<UrlCheck> => {
  if (typeof raw !== 'string' || !raw.trim()) return { ok: false, error: 'invalid url' }
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    return { ok: false, error: 'invalid url' }
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    // Текст ответа прежний («invalid url»): контракт маршрута не меняем, а
    // подробность (какая именно схема) — в журнале, не в ответе конвейеру.
    return { ok: false, error: 'invalid url' }
  }
  if (!url.hostname) return { ok: false, error: 'invalid url' }

  let addresses: string[]
  try {
    addresses = await resolveHostAddresses(url.hostname, opts.lookupImpl)
  } catch (error) {
    return {
      ok: false,
      error: `host not resolved: ${error instanceof Error ? error.message : String(error)}`,
    }
  }
  if (!addresses.length) return { ok: false, error: 'host not resolved' }
  const blocked = addresses.filter((address) => isPrivateAddress(address))
  if (blocked.length) {
    // Адрес не пишем в ответ целиком? Он и так из тела запроса — то есть от
    // отправителя. Но и в журнал лучше без значения: там может быть адрес
    // соседа по сети.
    return { ok: false, error: 'blocked address (internal network)' }
  }
  return { ok: true, url }
}

/**
 * Потолок на тело, которое гасим в ветке отказа, байт.
 *
 * Тело ошибки читается, чтобы освободить соединение; больше мегабайта читать
 * бессмысленно — тогда поток закрывается и соединение откроется заново.
 */
const DISCARD_BODY_LIMIT = 1024 * 1024

/**
 * Тело ответа в ветке отказа — дочитать и выбросить.
 *
 * ⚠️ ПОЧЕМУ ИМЕННО ЧТЕНИЕ, А НЕ ОТМЕНА (замер 02.12, локальный сервер,
 * 20 запросов с телом 200 КБ, счётчик TCP-соединений на сервере):
 *
 *   • тело не тронуто            → 20 соединений (сокет занят, keep-alive не
 *     работает: HTTP не отдаёт соединение обратно, пока тело не прочитано);
 *   • `response.body.cancel()`   → 39 соединений (сокет убит — пул не
 *     восстанавливается, стало хуже прежнего);
 *   • тело прочитано и выброшено → 2 соединения (пул работает).
 *
 * То есть освободить соединение можно только ДОЧИТАВ тело. Раньше ветки отказа
 * возвращались, не тронув тело: каждый отказ — новое TCP-соединение, старые
 * висят в TIME_WAIT. При приёме пачки постов с битыми картинками это десятки
 * занятых сокетов на стороне приёмника.
 *
 * Тело велико (больше потолка) — дочитывать не будем: поток закрывается, и
 * соединение придётся открыть заново. Это как прежде, но сокет не висит занятым.
 */
const discardBody = async (response: Response): Promise<void> => {
  if (!response.body) return
  let read = 0
  try {
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      read += chunk.length
      if (read > DISCARD_BODY_LIMIT) break
    }
  } catch {
    // Поток оборван или уже закрыт — освобождать нечего.
  }
}

/**
 * Тело ответа — с потолком по размеру.
 *
 * Потолок проверяется ДВАЖДЫ: по объявленному `content-length` (быстрый путь) и
 * по фактически прочитанному (единственный, которому можно верить: сервер
 * может не объявить размер вовсе или объявить неверно).
 *
 * ⚠️ ПОЧЕМУ ОТКАЗ ТОЖЕ ОСВОБОЖДАЕТ СОЕДИНЕНИЕ (разбор #832). Раньше оба отказа
 * по размеру бросали исключение, НЕ дочитав тело: в первом случае тело не
 * читалось вовсе, во втором — читалось наполовину и бросалось. HTTP не отдаёт
 * сокет обратно в пул keep-alive, пока тело не прочитано, — то есть каждый отказ
 * оставлял соединение занятым (та же болезнь, что чинили в #538 для веток
 * «не-ok» и «не-картинка», — но до этого отказа доходили мимо).
 *
 * Замерено 02.12 на локальном сервере (20 запросов, тело 200 КБ, потолок 1 КБ):
 *   • было — 20 соединений и 20 висящих сокетов (тело не дочитано);
 *   • стало — 2 соединения, пул работает.
 *
 * Тексты отказа прежние: `too large: <объявленный> bytes` и
 * `too large: more than <потолок> bytes` — их видит приёмник в `warnings`.
 */
export const readBodyWithLimit = async (response: Response, maxBytes: number): Promise<Buffer> => {
  const declared = Number(response.headers.get('content-length') ?? '')
  if (Number.isFinite(declared) && declared > maxBytes) {
    // Тело в буфер не берём, но соединение освобождаем.
    await discardBody(response)
    throw new Error(`too large: ${declared} bytes`)
  }
  if (!response.body) return Buffer.alloc(0)
  const chunks: Buffer[] = []
  let total = 0
  let overflow = false
  let drained = 0
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    const buf = Buffer.from(chunk)
    total += buf.length
    if (overflow) {
      // Тело уже признано великим: дочитываем и выбрасываем, чтобы сокет
      // вернулся в пул, а не висел занятым.
      drained += buf.length
      if (drained > DISCARD_BODY_LIMIT) break
      continue
    }
    if (total > maxBytes) {
      overflow = true
      chunks.length = 0
      continue
    }
    chunks.push(buf)
  }
  if (overflow) throw new Error(`too large: more than ${maxBytes} bytes`)
  return Buffer.concat(chunks)
}

/**
 * Расширение файла по MIME.
 *
 * ⚠️ Регистр MIME-типа не важен (RFC 2045: «the type, subtype, and parameter
 * names are not case sensitive»): «Image/PNG» — тот же тип, что «image/png».
 * Раньше таблица искала по строке как есть, то есть «image/PNG» не
 * находился — и PNG сохранялся с расширением «.jpg» (файл отдавался с
 * чужим именем, хотя тип в базе был верный).
 */
export const extFromMime = (mime: string): string =>
  ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' })[
    mime.toLowerCase()
  ] ?? 'jpg'

/** Отказ с освобождением тела: сокет возвращается в пул keep-alive. */
const refuse = async (
  response: Response,
  error: string,
): Promise<{ ok: false; error: string }> => {
  await discardBody(response)
  return { ok: false, error }
}

export type DownloadedImage = {
  data: Buffer
  mime: string
}

/**
 * Скачать картинку: проверить адрес, проверить размер, отдать байты.
 *
 * Отказ — не исключение наружу, а строка: приёмник кладёт её в `warnings`
 * и продолжает приём поста (так же, как раньше на битой картинке).
 *
 * ⚠️ РЕДИРЕКТЫ ИДЁМ САМИ (замер 01.12). Раньше `fetch` следовал редиректам по
 * умолчанию, и адрес назначения НЕ ПРОВЕРЯЛСЯ НИКОГДА: проверялся только
 * первый адрес, который задаёт конвейер. То есть защита от SSRF (#498) держала
 * прямую ссылку, а один 302 её обходил полностью.
 *
 * Замер (живой стенд, два локальных сервера):
 *   • `checkImageUrl('http://127.0.0.1:<порт>/…')` → «blocked address
 *     (internal network)» — тот же адрес напрямую отвергается;
 *   • тот же адрес, но за 302 с «публичного» адреса → сервер его ПОЛУЧИЛ, а
 *     `downloadImage` вернул «OK, 8 байт» — то есть приёмник принял байты из
 *     внутренней сети бокса (там же живут своя БД и метаданные хостера).
 *
 * Теперь редиректы идутся вручную, и адрес каждого следующего шага проверяется
 * тем же правилом, что и первый. Публичный CDN с редиректом (как ВК) работает
 * как раньше — это поведение не изменилось.
 */
export const downloadImage = async (
  raw: unknown,
  opts: {
    maxBytes?: number
    timeoutMs?: number
    lookupImpl?: (host: string) => Promise<string[]>
    fetchImpl?: typeof fetch
  } = {},
): Promise<{ ok: true; image: DownloadedImage } | { ok: false; error: string }> => {
  const checked = await checkImageUrl(raw, { lookupImpl: opts.lookupImpl })
  if (!checked.ok) return { ok: false, error: checked.error }

  const maxBytes = opts.maxBytes ?? MAX_IMAGE_BYTES
  const timeoutMs = opts.timeoutMs ?? FETCH_TIMEOUT_MS
  const doFetch = opts.fetchImpl ?? fetch

  try {
    let target = checked.url
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const response = await doFetch(target, {
        signal: AbortSignal.timeout(timeoutMs),
        // Редиректы разбираем сами — иначе адрес назначения уходит мимо проверки.
        redirect: 'manual',
      })

      if (REDIRECT_STATUSES.has(response.status)) {
        const location = response.headers.get('location')
        if (!location) return await refuse(response, `HTTP ${response.status}`)
        let nextUrl: URL
        try {
          // Относительный редирект — от адреса, который сейчас опрашиваем.
          nextUrl = new URL(location, target)
        } catch {
          return await refuse(response, 'invalid url')
        }
        const rechecked = await checkImageUrl(nextUrl.toString(), { lookupImpl: opts.lookupImpl })
        if (!rechecked.ok) return await refuse(response, rechecked.error)
        // Тело 302 дочитываем и выбрасываем: иначе сокет остаётся занятым и
        // следующий шаг пойдёт по новому соединению (замер #538).
        await discardBody(response)
        target = rechecked.url
        continue
      }

      if (!response.ok) return await refuse(response, `HTTP ${response.status}`)
      // MIME-тип регистронезависим (RFC 2045): «Image/PNG» — тот же тип, что
      // «image/png». Раньше сравнение шло как есть, и законный «Image/PNG»
      // отвергался как «not an image» — то есть приёмник ТЕРЯЛ фотографию из
      // поста (замер 03.12, промт КАРМАНА #1081). Текст отказа прежний, но
      // для типа в нижнем регистре — побайтно.
      const mime = (response.headers.get('content-type')?.split(';')[0]?.trim() || 'image/jpeg').toLowerCase()
      if (!mime.startsWith('image/')) return await refuse(response, `not an image: ${mime}`)
      const data = await readBodyWithLimit(response, maxBytes)
      return { ok: true, image: { data, mime } }
    }
    return { ok: false, error: 'too many redirects' }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'fetch failed' }
  }
}
