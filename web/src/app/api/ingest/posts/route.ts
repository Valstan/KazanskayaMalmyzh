import { getPayload } from 'payload'
import { NextResponse } from 'next/server'

import config from '@payload-config'
import {
  buildPostData,
  discardMedia,
  findExistingPost,
  isPublished,
  normalizeDate,
  normalizeRubric,
  normalizeVideos,
  secretMatches,
  writePost,
  type IncomingVideo,
} from '../../../../lib/ingest'

// Приёмник ВК-конвейера Сарафана (D-015, HITL Этап-2). Сайт — только приёмник:
// Сарафан присылает пост POST'ом, сайт в ВК сам не ходит. Харвест вМалмыже.
//
// Контракт: POST /api/ingest/posts, заголовок X-Gateway-Key (или Bearer), JSON:
// {
//   vkPostId:  string   — обязателен, ключ идемпотентности ("-12345_678")
//   sourceUrl: string   — обязателен, ссылка на оригинал (атрибуция)
//   title?:    string   — если нет, берём начало текста
//   text?:     string   — plain text поста, абзацы через \n
//   rubric?:   string   — slug рубрики (см. RUBRICS в lib/ingest.ts)
//   date?:     string   — ISO-дата оригинального поста
//   images?:   Array<string | { url, alt? }>  — перекладываем к себе (ВК-CDN протухает)
//   videos?:   Array<string | { url, title? }> — не перекладываем, ссылка на плеер ВК
//   publishedAt?: string
//   publish?:  boolean  — явная публикация вместо draft, требует X-Publish-Key
// }
//
// Секреты (#008, env бокса + зеркало в KARMAN):
//   INGEST_GATEWAY_KEY — право присылать. Не совпадает с GATEWAY_KEY_KAZANSKAYA
//     (тот — наш ключ к шлюзу Сарафана): общий ключ аутентифицирует организацию,
//     а не право (#107), поэтому входящий и исходящий каналы — разные секреты.
//   INGEST_PUBLISH_KEY — право публиковать; без него `publish` игнорируется,
//     пост создаётся черновиком и в ответе идёт warning. Пока agree-rate
//     конвейера для нашего сайта не измерен, автопубликации нет — всё draft,
//     публикует редактор из админки.
// Повтор того же vkPostId не дублирует: draft обновляется, published не трогается,
// рубрика при повторе не перезаписывается (принадлежит редактору), пустая — дозаполняется.
//
// ⚠️ Гонка (разбор #480): два одинаковых запроса конвейера могут пройти проверку
// «есть ли такой пост» одновременно. Раньше второй упирался в уникальный индекс
// `source.vkPostId` и ронял приём в 500 — то есть успешная доставка выглядела
// как поломка, а конвейер ретраил. Теперь такой отказ — это «уже есть»: пост
// создаётся первым запросом, второй его обновляет. Файлы, переложенные в ходе
// приёма, но не привязанные к посту, откатываются (иначе они остаются мусором
// в медиатеке).

type IncomingImage = string | { url: string; alt?: string }

const MAX_IMAGES = 10
const MAX_IMAGE_BYTES = 15 * 1024 * 1024
const FETCH_TIMEOUT_MS = 20_000

const mayPublish = (request: Request): boolean =>
  secretMatches(request.headers.get('x-publish-key') ?? '', process.env.INGEST_PUBLISH_KEY)

const isAuthorized = (request: Request): boolean => {
  const given =
    request.headers.get('x-gateway-key') ?? request.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? ''
  return secretMatches(given, process.env.INGEST_GATEWAY_KEY)
}

const extFromMime = (mime: string): string =>
  ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' })[mime] ?? 'jpg'

export async function POST(request: Request): Promise<NextResponse> {
  if (!process.env.INGEST_GATEWAY_KEY) {
    return NextResponse.json({ error: 'ingest is not configured' }, { status: 503 })
  }
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }

  let body: {
    vkPostId?: string
    sourceUrl?: string
    title?: string
    text?: string
    rubric?: string
    date?: string
    images?: IncomingImage[]
    videos?: IncomingVideo[]
    publishedAt?: string
    publish?: boolean
  }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'invalid JSON body' }, { status: 400 })
  }

  const vkPostId = typeof body.vkPostId === 'string' ? body.vkPostId.trim() : ''
  const sourceUrl = typeof body.sourceUrl === 'string' ? body.sourceUrl.trim() : ''
  const text = typeof body.text === 'string' ? body.text.trim() : ''
  const title =
    (typeof body.title === 'string' && body.title.trim()) || (text ? `${text.slice(0, 80)}${text.length > 80 ? '…' : ''}` : '')

  if (!vkPostId) return NextResponse.json({ error: 'vkPostId is required' }, { status: 400 })
  if (!sourceUrl) return NextResponse.json({ error: 'sourceUrl is required' }, { status: 400 })
  if (!title) return NextResponse.json({ error: 'title or text is required' }, { status: 400 })

  const payload = await getPayload({ config })
  const warnings: string[] = []
  let publish = body.publish === true
  if (publish && !mayPublish(request)) {
    publish = false
    warnings.push('publish ignored: valid X-Publish-Key required, saved as draft')
  }
  const videos = normalizeVideos(body.videos, warnings)
  const rubric = normalizeRubric(body.rubric, warnings)

  // Даты проверяем здесь, а не в коллекции: неразбираемая дата в поле типа
  // `date` роняла всю запись (500 конвейеру), вместо того чтобы сказать «эту
  // дату не взяли, пост принят без неё».
  const date = normalizeDate(body.date)
  const publishedAt = normalizeDate(body.publishedAt)
  if (body.date && !date) warnings.push('date ignored: unparsable value')
  if (body.publishedAt && !publishedAt) warnings.push('publishedAt ignored: unparsable value')

  const existingPost = await findExistingPost(payload, vkPostId)

  if (existingPost && isPublished(existingPost)) {
    return NextResponse.json({ created: false, updated: false, id: existingPost.id, warnings }, { status: 200 })
  }
  const images = Array.isArray(body.images) ? body.images.slice(0, MAX_IMAGES) : []
  if (Array.isArray(body.images) && body.images.length > MAX_IMAGES) warnings.push(`images truncated to ${MAX_IMAGES}`)
  const mediaIds: number[] = []
  for (const [index, image] of images.entries()) {
    const url = typeof image === 'string' ? image : image?.url
    const alt = typeof image === 'object' && image?.alt ? image.alt : title
    if (!url || !/^https?:\/\//i.test(url)) {
      warnings.push(`image ${index}: invalid url`)
      continue
    }
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const mime = response.headers.get('content-type')?.split(';')[0]?.trim() || 'image/jpeg'
      if (!mime.startsWith('image/')) throw new Error(`not an image: ${mime}`)
      // Размер проверяем ДО скачивания: иначе тело уже лежит в памяти, и
      // ограничение в 15 МБ не защищает процесс от файла в сотни мегабайт.
      const declared = Number(response.headers.get('content-length') ?? '')
      if (Number.isFinite(declared) && declared > MAX_IMAGE_BYTES) {
        throw new Error(`too large: ${declared} bytes`)
      }
      const data = Buffer.from(await response.arrayBuffer())
      if (data.length > MAX_IMAGE_BYTES) throw new Error(`too large: ${data.length} bytes`)
      const media = await payload.create({
        collection: 'media',
        data: { alt },
        file: {
          data,
          mimetype: mime,
          name: `vk-${vkPostId.replace(/[^\w-]/g, '_')}-${index}.${extFromMime(mime)}`,
          size: data.length,
        },
      })
      mediaIds.push(media.id)
    } catch (error) {
      warnings.push(`image ${index}: ${error instanceof Error ? error.message : 'fetch failed'}`)
    }
  }

  const data = buildPostData({
    title,
    text,
    vkPostId,
    sourceUrl,
    publish,
    videos,
    mediaIds,
    rubric,
    date,
    publishedAt,
  })

  // Запись поста. `writePost` закрывает гонку по ключу идемпотентности
  // (`source.vkPostId`): два одинаковых запроса конвейера, прошедшие проверку
  // «есть ли такой пост» одновременно, больше не роняют приём в 500 — второй
  // обновляет пост, созданный первым, как при обычной повторной доставке.
  let outcome
  try {
    outcome = await writePost(payload, { existing: existingPost, data, publish, rubric, mediaIds })
  } catch (error) {
    // Пост не записался — переложенные файлы остались бы в медиатеке без поста.
    await discardMedia(payload, mediaIds)
    throw error
  }

  if (outcome.kind === 'skipped') {
    // Пост успел опубликоваться (параллельный запрос с правом публикации) —
    // опубликованное приёмник не трогает, и наши файлы ему не нужны.
    await discardMedia(payload, mediaIds)
    return NextResponse.json({ created: false, updated: false, id: outcome.id, warnings }, { status: 200 })
  }

  if (outcome.kind === 'updated') {
    return NextResponse.json(
      { created: false, updated: true, published: publish, id: outcome.id, warnings },
      { status: 200 },
    )
  }

  return NextResponse.json({ created: true, published: publish, id: outcome.id, warnings }, { status: 201 })
}
