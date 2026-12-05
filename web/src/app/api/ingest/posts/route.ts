import { getPayload } from 'payload'
import { NextResponse } from 'next/server'

import config from '@payload-config'
import { errorOrText } from '../../../../lib/errors'
import {
  bodyText,
  buildPostData,
  discardMedia,
  findExistingPost,
  gatewayKeyFromHeaders,
  INGEST_BODY_SOURCE_URL_KEY,
  INGEST_BODY_VK_POST_ID_KEY,
  isPublished,
  normalizeDate,
  normalizeRubric,
  normalizeVideos,
  secretMatches,
  writePost,
  type IncomingVideo,
} from '../../../../lib/ingest'
import { downloadImage, extFromMime, MAX_IMAGE_BYTES } from '../../../../lib/ingestImage'
import { readJsonBody } from '../../../../lib/jsonBody'

// Приёмник ВК-конвейера Сарафана (D-015, HITL Этап-2). Сайт — только приёмник:
// Сарафан присылает пост POST'ом, сайт в ВК сам не ходит. Харвест вМалмыже.
//
// Контракт: POST /api/ingest/posts, заголовок X-Gateway-Key (или Bearer), JSON:
// {
//   vkPostId:  string   — обязателен, ключ идемпотентности ("-12345_678")
//   sourceUrl: string   — обязателен, ссылка на оригинал (атрибуция)
//   title?:    string   — если нет, берём начало текста
//   text?:     string   — plain text поста, абзацы через \n
//   rubric?:   string   — slug рубрики (см. RUBRIC_VALUES в lib/rubrics.ts)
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

const mayPublish = (request: Request): boolean =>
  secretMatches(request.headers.get('x-publish-key') ?? '', process.env.INGEST_PUBLISH_KEY)

const isAuthorized = (request: Request): boolean => {
  // Заголовки равнозначны: «X-Gateway-Key (или Bearer)». Источник выбирается
  // в `lib/ingest.ts` → `gatewayKeyFromHeaders`: пустой `X-Gateway-Key` — это
  // «источника нет», а не «источник есть и пустой», поэтому он не перекрывает
  // валидный `Authorization: Bearer …` (замер 01.12).
  return secretMatches(gatewayKeyFromHeaders(request.headers), process.env.INGEST_GATEWAY_KEY)
}

export async function POST(request: Request): Promise<NextResponse> {
  if (!process.env.INGEST_GATEWAY_KEY) {
    return NextResponse.json({ error: 'ingest is not configured' }, { status: 503 })
  }
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }

  // Тело — объект. `null` разбирается в JSON без ошибки, но обращение к полю
  // тела упало бы TypeError'ом (500 вместо 400) — см. `lib/jsonBody.ts`.
  //
  // ⚠️ КЛЮЧИ ТЕЛА — ВНЕШНИЙ КОНТРАКТ (конвейер Сарафана), а не имена полей
  // коллекции: имена полей живут в `fields/postSource.ts`, ключи тела — в
  // `lib/ingest.ts`. Раньше и те, и другие были написаны руками в этом файле,
  // и отличить их можно было только по тому, что попадало в тело запроса, а
  // что — в запись базы (промт КАРМАНА #1239).
  const parsed = await readJsonBody<{
    [INGEST_BODY_VK_POST_ID_KEY]?: string
    [INGEST_BODY_SOURCE_URL_KEY]?: string
    title?: string
    text?: string
    rubric?: string
    date?: string
    images?: IncomingImage[]
    videos?: IncomingVideo[]
    publishedAt?: string
    publish?: boolean
  }>(request)
  if (!parsed.ok) return NextResponse.json({ error: 'invalid JSON body' }, { status: 400 })
  const body = parsed.body

  // ЗНАЧЕНИЯ, а не имена полей: `postKey` — ключ идемпотентности, `originUrl` —
  // ссылка на оригинал. Имя поля — `source.vkPostId` (владелец —
  // `fields/postSource.ts`), ключ тела — `vkPostId` (внешний контракт).
  const postKey = bodyText(body, INGEST_BODY_VK_POST_ID_KEY)
  const originUrl = bodyText(body, INGEST_BODY_SOURCE_URL_KEY)
  const text = bodyText(body, 'text')
  const title = bodyText(body, 'title') || (text ? `${text.slice(0, 80)}${text.length > 80 ? '…' : ''}` : '')

  if (!postKey) return NextResponse.json({ error: `${INGEST_BODY_VK_POST_ID_KEY} is required` }, { status: 400 })
  if (!originUrl) return NextResponse.json({ error: `${INGEST_BODY_SOURCE_URL_KEY} is required` }, { status: 400 })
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

  const existingPost = await findExistingPost(payload, postKey)

  if (existingPost && isPublished(existingPost)) {
    return NextResponse.json({ created: false, updated: false, id: existingPost.id, warnings }, { status: 200 })
  }
  const images = Array.isArray(body.images) ? body.images.slice(0, MAX_IMAGES) : []
  if (Array.isArray(body.images) && body.images.length > MAX_IMAGES) warnings.push(`images truncated to ${MAX_IMAGES}`)
  const mediaIds: number[] = []
  for (const [index, image] of images.entries()) {
    const url = typeof image === 'string' ? image : image?.url
    const alt = typeof image === 'object' && image?.alt ? image.alt : title
    // ⚠️ Адрес картинки задаёт конвейер, то есть он приходит из тела запроса.
    // Раньше сервер скачивал ЛЮБОЙ адрес как есть: замерено на стенде 01.12 —
    // `http://127.0.0.1:5432/` (своя БД) и `http://127.0.0.1:3101/` (сам сайт)
    // действительно скачивались сервером. Теперь адрес проверяется ДО похода:
    // внутренние адреса (loopback, частная сеть, link-local) — отказ.
    // Подробности и граница защиты — в `lib/ingestImage.ts`.
    const downloaded = await downloadImage(url, { maxBytes: MAX_IMAGE_BYTES })
    if (!downloaded.ok) {
      warnings.push(`image ${index}: ${downloaded.error}`)
      continue
    }
    const { data, mime } = downloaded.image
    try {
      const media = await payload.create({
        collection: 'media',
        data: { alt },
        file: {
          data,
          mimetype: mime,
          name: `vk-${postKey.replace(/[^\w-]/g, '_')}-${index}.${extFromMime(mime)}`,
          size: data.length,
        },
      })
      mediaIds.push(media.id)
    } catch (error) {
      warnings.push(`image ${index}: ${errorOrText(error, 'fetch failed')}`)
    }
  }

  // Запись поста. `writePost` закрывает гонку по ключу идемпотентности
  // (`source.vkPostId`): два одинаковых запроса конвейера, прошедшие проверку
  // «есть ли такой пост» одновременно, больше не роняют приём в 500 — второй
  // обновляет пост, созданный первым, как при обычной повторной доставке.
  //
  // ⚠️ Сборка тела поста — ВНУТРИ этой защиты (промт КАРМАНА #920). Файлы к
  // этому моменту уже лежат в медиатеке, поэтому любой отказ после их создания
  // обязан их убрать: иначе в медиатеке остаются сироты (файлы без поста), и
  // при повторной доставке конвейера их становится больше. Раньше откат
  // накрывал только отказ записи, а падение при сборке тела (например на
  // не-строковом заголовке видео) уводило конвейеру в 500 и оставляло файлы.
  let outcome
  try {
    const data = buildPostData({
      title,
      text,
      postKey,
      originUrl,
      publish,
      videos,
      mediaIds,
      rubric,
      date,
      publishedAt,
    })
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
