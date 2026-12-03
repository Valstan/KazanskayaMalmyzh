import http from 'node:http'

import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  checkImageUrl,
  downloadImage,
  extFromMime,
  isPrivateAddress,
  MAX_REDIRECTS,
  readBodyWithLimit,
  resolveHostAddresses,
} from './ingestImage'

// Скачивание картинки приёмником ВК.
//
// ⚠️ ЧТО ЗДЕСЯ ПРОВЕРЯЕТСЯ (разбор #498): адрес картинки задаёт конвейер —
// то есть приходит из тела запроса. Замерено на стенде 01.12: сервер скачивал
// `http://127.0.0.1:5432/` (своя БД), `http://127.0.0.1:3101/` (сам сайт) и
// `http://[::1]:3101/`. То есть адрес был «рукой конвейера», а сервер ходил по
// внутренней сети бокса. Здесь — правило, по которому такие адреса
// отвергаются, и граница: публичный CDN ВК проходит.

const PUBLIC_LOOKUP = async (): Promise<string[]> => ['93.184.216.34']

describe('внутренние адреса', () => {
  it('loopback, частные сети, link-local и CGNAT — внутренние', () => {
    for (const ip of [
      '127.0.0.1',
      '127.1.2.3',
      '0.0.0.0',
      '10.0.0.5',
      '172.16.5.4',
      '172.31.255.255',
      '192.168.1.10',
      '100.64.0.1',
      '169.254.169.254',
      '224.0.0.1',
      '255.255.255.255',
    ]) {
      expect(isPrivateAddress(ip), ip).toBe(true)
    }
  })

  it('IPv6: loopback, unspecified, ULA, link-local, multicast, IPv4-внутри', () => {
    for (const ip of [
      '::1',
      '::',
      'fc00::1',
      'fd12:3456::1',
      'fe80::1',
      'ff02::1',
      '::ffff:127.0.0.1',
      '::ffff:10.0.0.1',
      '64:ff9b::7f00:1',
    ]) {
      expect(isPrivateAddress(ip), ip).toBe(true)
    }
  })

  // ⚠️ IPv4-внутри IPv6 в точечной записи (`::ffff:8.8.8.8`, `64:ff9b::8.8.8.8`)
  // Раньше НЕ разбиралось: кусок с IPv4 даёт две группы, а число «пустых» групп
  // считалось по кускам — длина становилась девятью, разбор проваливался, и адрес
  // уходил в «не разобрали → считаем небезопасным». Замерено 01.12: публичный
  // `::ffff:8.8.8.8` отвергался как внутренний, и объявленные в коде ветки
  // v4-mapped / NAT64 не срабатывали никогда.
  it('IPv4-внутри IPv6: публичный вложенный адрес — НЕ внутренний', () => {
    for (const ip of ['::ffff:8.8.8.8', '64:ff9b::8.8.8.8', '::ffff:172.32.0.1']) {
      expect(isPrivateAddress(ip), ip).toBe(false)
    }
  })

  it('IPv4-внутри IPv6: внутренний вложенный адрес — внутренний', () => {
    for (const ip of [
      '::ffff:127.0.0.1',
      '::ffff:10.0.0.1',
      '::ffff:169.254.169.254',
      '64:ff9b::127.0.0.1',
      '64:ff9b::10.0.0.1',
      '::ffff:0:0',
    ]) {
      expect(isPrivateAddress(ip), ip).toBe(true)
    }
  })

  it('публичные адреса — не внутренние', () => {
    for (const ip of ['93.184.216.34', '8.8.8.8', '172.32.0.1', '192.169.0.1', '2606:4700::1111']) {
      expect(isPrivateAddress(ip), ip).toBe(false)
    }
  })
})

describe('проверка адреса картинки', () => {
  it('внутренний адрес — отказ (loopback, своя БД, метаданные хостера)', async () => {
    for (const raw of [
      'http://127.0.0.1:5432/',
      'http://127.0.0.1:3101/robots.txt',
      'http://[::1]:3101/robots.txt',
      'http://169.254.169.254/latest/meta-data/',
      'http://10.0.0.5/x.jpg',
    ]) {
      const checked = await checkImageUrl(raw)
      expect(checked.ok, raw).toBe(false)
    }
  })

  it('localhost отвергается, когда он resolves во внутренний адрес', async () => {
    const checked = await checkImageUrl('http://localhost:3001/x.jpg', {
      lookupImpl: async () => ['127.0.0.1'],
    })
    expect(checked.ok).toBe(false)
  })

  it('схема не http(s) — «invalid url» (текст ответа прежний)', async () => {
    const checked = await checkImageUrl('ftp://example.com/x.jpg')
    expect(checked).toEqual({ ok: false, error: 'invalid url' })
  })

  it('не-URL — «invalid url»', async () => {
    expect(await checkImageUrl('не адрес')).toEqual({ ok: false, error: 'invalid url' })
    expect(await checkImageUrl(undefined)).toEqual({ ok: false, error: 'invalid url' })
  })

  it('имя не разрешилось — отказ, а не «скачиваем как есть»', async () => {
    const checked = await checkImageUrl('https://cdn.example.com/x.jpg', {
      lookupImpl: async () => {
        throw new Error('ENOTFOUND')
      },
    })
    expect(checked.ok).toBe(false)
  })

  it('публичный адрес проходит', async () => {
    const checked = await checkImageUrl('https://cdn.example.com/x.jpg', { lookupImpl: PUBLIC_LOOKUP })
    expect(checked.ok).toBe(true)
  })

  it('один из адресов внутренний — отказ (резолв отдаёт и публичный, и свой)', async () => {
    const checked = await checkImageUrl('https://cdn.example.com/x.jpg', {
      lookupImpl: async () => ['93.184.216.34', '127.0.0.1'],
    })
    expect(checked.ok).toBe(false)
  })

  it('IPv6-имя из URL разбирается без скобок', async () => {
    expect(await resolveHostAddresses('[::1]')).toEqual(['::1'])
    expect(await resolveHostAddresses('127.0.0.1')).toEqual(['127.0.0.1'])
  })
})

describe('потолок на размер', () => {
  it('объявленный content-length больше потолка — отказ до чтения', async () => {
    const response = new Response(new Uint8Array([1, 2, 3]), {
      headers: { 'content-length': '1000' },
    })
    await expect(readBodyWithLimit(response, 10)).rejects.toThrow(/too large/)
  })

  it('без content-length тело всё равно ограничено (сервер не объявил размер)', async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(8))
        controller.enqueue(new Uint8Array(8))
        controller.close()
      },
    })
    const response = new Response(stream)
    expect(response.headers.get('content-length')).toBeNull()
    await expect(readBodyWithLimit(response, 10)).rejects.toThrow(/too large/)
  })

  it('тело в пределах потолка читается целиком', async () => {
    const response = new Response(new Uint8Array([1, 2, 3]))
    const data = await readBodyWithLimit(response, 10)
    expect(data.length).toBe(3)
  })
})

describe('скачивание картинки', () => {
  it('внутренний адрес не скачивается ВООБЩЕ (запроса к нему нет)', async () => {
    const fetchImpl = vi.fn()
    const result = await downloadImage('http://127.0.0.1:5432/', {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })
    expect(result.ok).toBe(false)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('не-картинка по content-type — отказ с прежним текстом', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response('User-agent: *', { headers: { 'content-type': 'text/plain' } }),
    )
    const result = await downloadImage('https://cdn.example.com/x.jpg', {
      lookupImpl: PUBLIC_LOOKUP,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })
    expect(result).toEqual({ ok: false, error: 'not an image: text/plain' })
  })

  // ⚠️ MIME-тип регистронезависим (RFC 2045: «the type, subtype, and parameter
  // names are not case sensitive»). Сервер вправе ответить «Image/PNG» — и это
  // тот же тип, что «image/png».
  it('MIME-тип в верхнем регистре — это тот же картинный тип', async () => {
    // БЫЛО: `mime.startsWith('image/')` сравнивался регистрозависимо, то есть
    // законный «Image/PNG» отвергался как «not an image» — и приёмник терял
    // фотографию из поста без единого предупреждения конвейеру.
    const fetchImpl = vi.fn(async () =>
      new Response(new Uint8Array([1, 2, 3, 4]), { headers: { 'content-type': 'Image/PNG' } }),
    )
    const result = await downloadImage('https://cdn.example.com/x.png', {
      lookupImpl: PUBLIC_LOOKUP,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })
    expect(result.ok).toBe(true)
    expect(result.ok && result.image.mime).toBe('image/png')
  })

  it('не-картинка в верхнем регистре — отказ, и текст прежний', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response('User-agent: *', { headers: { 'content-type': 'Text/Plain' } }),
    )
    const result = await downloadImage('https://cdn.example.com/x.jpg', {
      lookupImpl: PUBLIC_LOOKUP,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })
    expect(result).toEqual({ ok: false, error: 'not an image: text/plain' })
  })

  it('картинка приходит байтами и mime', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(new Uint8Array([1, 2, 3, 4]), { headers: { 'content-type': 'image/png' } }),
    )
    const result = await downloadImage('https://cdn.example.com/x.jpg', {
      lookupImpl: PUBLIC_LOOKUP,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.image.mime).toBe('image/png')
      expect(result.image.data.length).toBe(4)
    }
  })

  it('HTTP-ошибка — отказ с кодом', async () => {
    const fetchImpl = vi.fn(async () => new Response('', { status: 404 }))
    const result = await downloadImage('https://cdn.example.com/x.jpg', {
      lookupImpl: PUBLIC_LOOKUP,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })
    expect(result).toEqual({ ok: false, error: 'HTTP 404' })
  })
})

describe('расширение файла', () => {
  it('по mime, с прежним запасным вариантом', () => {
    expect(extFromMime('image/jpeg')).toBe('jpg')
    expect(extFromMime('image/png')).toBe('png')
    expect(extFromMime('image/webp')).toBe('webp')
    expect(extFromMime('image/gif')).toBe('gif')
    expect(extFromMime('image/svg+xml')).toBe('jpg')
  })

  it('регистр MIME-типа не влияет на расширение (RFC 2045)', () => {
    // БЫЛО: таблица искала по строке как есть, то есть «image/PNG» не
    // находился и PNG сохранялся с расширением «.jpg».
    expect(extFromMime('image/PNG')).toBe('png')
    expect(extFromMime('IMAGE/JPEG')).toBe('jpg')
  })
})

// ── Редиректы (разбор #507) ──────────────────────────────────────────────────
//
// ⚠️ ГДЕ БЫЛА ДЫРА (замер 01.12 на стенде, два локальных сервера):
//   • `checkImageUrl('http://127.0.0.1:<порт>/…')` → «blocked address
//     (internal network)» — тот же адрес напрямую отвергается;
//   • тот же адрес, но за 302 с «публичного» адреса → сервер его ПОЛУЧИЛ, а
//     `downloadImage` вернул «OK, 8 байт» — то есть приёмник принял байты из
//     внутренней сети бокса (там же своя БД и метаданные хостера).
//
// Причина: `fetch` следовал редиректам сам (по умолчанию `redirect: 'follow'`),
// а адрес назначения редиректа не проверялся НИКОГДА — проверялся только
// первый адрес, который задаёт конвейер.

const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

const servers: http.Server[] = []

const listen = async (handler: http.RequestListener): Promise<number> => {
  const server = http.createServer(handler)
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('порт не получен')
  return address.port
}

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve()))),
  )
})

describe('редиректы', () => {
  it('редирект на внутренний адрес — отказ, и по нему НИ ОДНОГО запроса не ушло', async () => {
    const internalHits: string[] = []
    const internalPort = await listen((req, res) => {
      internalHits.push(req.url ?? '')
      res.writeHead(200, { 'content-type': 'image/png' })
      res.end(PNG_BYTES)
    })
    const publicPort = await listen((_req, res) => {
      res.writeHead(302, { location: `http://127.0.0.1:${internalPort}/latest/meta-data/iam` })
      res.end()
    })

    const result = await downloadImage(`http://localhost:${publicPort}/start.png`, {
      // Публичный адрес для первого шага — ровно как у публичного CDN.
      lookupImpl: async () => ['93.184.216.34'],
    })

    expect(result).toEqual({ ok: false, error: 'blocked address (internal network)' })
    // Главное здесь — вторая строка: без неё тест проходит и тогда, когда по
    // внутреннему адресу всё-таки сходили бы (то есть проверяет сам себя).
    expect(internalHits).toEqual([])
  })

  it('редирект на публичный адрес — картинка приходит (поведение прежнее)', async () => {
    const calls: string[] = []
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      calls.push(String(input))
      if (calls.length === 1) {
        return new Response(null, { status: 302, headers: { location: 'https://cdn.example.com/final.png' } })
      }
      return new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/png' } })
    })

    const result = await downloadImage('https://cdn.example.com/start.png', {
      lookupImpl: PUBLIC_LOOKUP,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })

    expect(result.ok).toBe(true)
    expect(calls).toEqual(['https://cdn.example.com/start.png', 'https://cdn.example.com/final.png'])
  })

  it('цепочка редиректов упирается в потолок, а не крутится вечно', async () => {
    const fetchImpl = vi.fn(
      async () => new Response(null, { status: 302, headers: { location: 'https://cdn.example.com/next.png' } }),
    )

    const result = await downloadImage('https://cdn.example.com/start.png', {
      lookupImpl: PUBLIC_LOOKUP,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })

    expect(result).toEqual({ ok: false, error: 'too many redirects' })
    expect(fetchImpl.mock.calls.length).toBe(MAX_REDIRECTS + 1)
  })

  it('редирект без Location — отказ, а не попытка скачать пустое тело', async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 302 }))

    const result = await downloadImage('https://cdn.example.com/start.png', {
      lookupImpl: PUBLIC_LOOKUP,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })

    expect(result).toEqual({ ok: false, error: 'HTTP 302' })
  })
})

// ── Освобождение соединения (разбор #538) ────────────────────────────────────
//
// ⚠️ ЧТО БЫЛО (замер 02.12, локальный сервер, 20 запросов с телом 200 КБ):
//   • 500 с телом, тело НЕ прочитано → 20 СОЕДИНЕНИЙ;
//   • 302 с телом, тело не прочитано → 39 соединений;
//   • 200 image/png, тело прочитано → 2 соединения (норма).
//
// То есть ветка отказа оставляла сокет занятым: HTTP не отдаёт соединение обратно
// в пул keep-alive, пока тело не прочитано. Каждый отказ — новое TCP-соединение,
// старые висят в TIME_WAIT: при приёме пачки постов с битыми картинками это
// десятки сокетов на стороне приёмника.
//
// Отдельный замер той же стенки: `body.cancel()` хуже — 39 соединений (сокет
// убивается, пул не восстанавливается). Освободить соединение можно только
// ДОЧИТАВ тело: поэтому в ветках отказа тело читается и выбрасывается.

/** Сервер, считающий TCP-соединения. */
const countingServer = async (
  handler: http.RequestListener,
): Promise<{ port: number; connections: () => number }> => {
  let connections = 0
  const server = http.createServer(handler)
  server.on('connection', () => {
    connections++
  })
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('порт не получен')
  return { port: address.port, connections: () => connections }
}

/**
 * fetch, который переписывает адрес на локальный сервер (адрес — публичный).
 *
 * ⚠️ `init` обязателен и передаётся дальше: `downloadImage` ходит с
 * `redirect: 'manual'`, и если стенд его потеряет, undici пойдёт по редиректу
 * сам — мимо проверки адреса (ровно та дыра, что закрывали в #507).
 */
const fetchToPort =
  (port: number) =>
  (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    url.host = `127.0.0.1:${port}`
    return fetch(url, init)
  }) as unknown as typeof fetch

describe('освобождение соединения в ветках отказа', () => {
  it('отказ по HTTP-статусу не держит сокет — соединение переиспользуется', async () => {
    const { port, connections } = await countingServer((_req, res) => {
      res.writeHead(500, { 'content-type': 'text/plain' })
      res.end('x'.repeat(200_000))
    })

    for (let i = 0; i < 20; i++) {
      const result = await downloadImage('http://public.test/x.png', {
        lookupImpl: PUBLIC_LOOKUP,
        fetchImpl: fetchToPort(port),
      })
      // Текст отказа прежний — чинится только освобождение ресурса.
      expect(result).toEqual({ ok: false, error: 'HTTP 500' })
    }

    // Было 20 соединений (по одному на запрос). Теперь — пул keep-alive.
    expect(connections()).toBeLessThanOrEqual(3)
  })

  it('не-картинка по content-type — тоже освобождает соединение', async () => {
    const { port, connections } = await countingServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/plain' })
      res.end('x'.repeat(200_000))
    })

    for (let i = 0; i < 20; i++) {
      const result = await downloadImage('http://public.test/x.png', {
        lookupImpl: PUBLIC_LOOKUP,
        fetchImpl: fetchToPort(port),
      })
      expect(result).toEqual({ ok: false, error: 'not an image: text/plain' })
    }

    expect(connections()).toBeLessThanOrEqual(3)
  })

  it('редирект: тело 302 не висит — следующий шаг идёт по тому же соединению', async () => {
    const { port, connections } = await countingServer((req, res) => {
      if ((req.url ?? '').startsWith('/start')) {
        res.writeHead(302, { location: 'http://public.test/final.png' })
        res.end('x'.repeat(200_000))
        return
      }
      res.writeHead(200, { 'content-type': 'image/png' })
      res.end(PNG_BYTES)
    })

    for (let i = 0; i < 20; i++) {
      const result = await downloadImage('http://public.test/start.png', {
        lookupImpl: PUBLIC_LOOKUP,
        fetchImpl: fetchToPort(port),
      })
      expect(result.ok ? 'ok' : JSON.stringify(result)).toBe('ok')
    }

    // Было 39-40 соединений (тело каждого 302 — занятый сокет). Теперь — пул.
    expect(connections()).toBeLessThanOrEqual(5)
  })
})

// ── Отказ по размеру тоже освобождает соединение (разбор #832) ───────────────
//
// ⚠️ ГДЕ БЫЛА ДЫРА. Ветки отказа «не-ok» и «не-картинка» починили в #538: тело
// дочитывается и выбрасывается, сокет возвращается в пул. А отказ ПО РАЗМЕРУ
// шёл мимо: `readBodyWithLimit` бросал исключение, НЕ дочитав тело. В первом
// случае (объявленный content-length больше потолка) тело не читалось вовсе, во
// втором (фактический размер больше потолка) — читалось наполовину и бросалось.
//
// Тот же класс, что и в #538: HTTP не отдаёт соединение обратно в пул
// keep-alive, пока тело не прочитано. То есть каждый отказ по размеру оставлял
// сокет занятым.
//
// Замерено 02.12 (локальный сервер, 20 запросов, тело 200 КБ, потолок 1 КБ):
//   • было — 20 соединений и 20 висящих сокетов;
//   • стало — 2 соединения, пул работает.

describe('отказ по размеру освобождает соединение', () => {
  it('объявленный размер больше потолка — сокет не висит занятым', async () => {
    const { port, connections } = await countingServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'image/png', 'content-length': '200000' })
      res.end('x'.repeat(200_000))
    })

    for (let i = 0; i < 20; i++) {
      const result = await downloadImage('http://public.test/x.png', {
        lookupImpl: PUBLIC_LOOKUP,
        fetchImpl: fetchToPort(port),
        maxBytes: 1000,
      })
      // Текст отказа прежний — чинится только освобождение ресурса.
      expect(result).toEqual({ ok: false, error: 'too large: 200000 bytes' })
    }

    // Было 20 соединений (тело не прочитано — сокет занят). Теперь — пул.
    expect(connections()).toBeLessThanOrEqual(3)
  })

  it('фактический размер больше потолка — сокет тоже не висит', async () => {
    // Без content-length: сервер не объявил размер, потолок превышен в середине.
    const { port, connections } = await countingServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'image/png' })
      res.write('x'.repeat(200_000))
      res.end()
    })

    for (let i = 0; i < 20; i++) {
      const result = await downloadImage('http://public.test/x.png', {
        lookupImpl: PUBLIC_LOOKUP,
        fetchImpl: fetchToPort(port),
        maxBytes: 1000,
      })
      expect(result).toEqual({ ok: false, error: 'too large: more than 1000 bytes' })
    }

    expect(connections()).toBeLessThanOrEqual(3)
  })
})
