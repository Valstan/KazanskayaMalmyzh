import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { getPayload, ValidationError } from 'payload'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { ESA_SUB_FIELD } from '../fields/esaSub'
import {
  POST_SOURCE_URL_FIELD,
  POST_SOURCE_VK_POST_ID_FIELD,
  postSourceVkPostIdWhere,
} from '../fields/postSource'
import {
  VISITOR_FACT_KEY_FIELD,
  VISITOR_FACT_SOURCE_FIELD,
  VISITOR_FACT_VALUE_FIELD,
} from '../fields/visitorFacts'

import { FACT_SOURCE_SELF, missingFactKeys } from './facts'
import { isUniqueViolation } from './dbErrors'
import { buildPostData, discardMedia, findExistingPost, writePost } from './ingest'
import { emailFieldRule, findSubscriberByToken, hashToken, mintToken, normalizeEmail, restoreSubscriberToken } from './notify'
import { deleteProfile, loadFacts, upsertFact } from './profile'

// Медиатест кладёт файлы на диск — поэтому каталог хранилища уводим во временную
// папку, а не в public/media репозитория. Конфиг импортируется динамически
// именно поэтому: `staticDir` читает MEDIA_DIR в момент импорта.
const MEDIA_DIR = path.join(os.tmpdir(), 'kazanskaya-media-test-480')
process.env.MEDIA_DIR = MEDIA_DIR
const { default: config } = await import('../payload.config')
// `lib/posts` тянет `lib/published` → `payload.config`. Импорт динамический и
// ПОСЛЕ конфига — иначе конфиг уехал бы в статический импорт и MEDIA_DIR не
// успел бы выставиться (см. шапку файла: медиатест кладёт файлы на диск).
const { findPostBySlug } = await import('./posts')

// Интеграционные наборы против настоящей БД — **все в одном файле, и это не
// случайность**.
//
// Пока нет DATABASE_URL — набор пропускается: в CI сервис Postgres есть, а на
// машине разработчика тест без базы запускаться не должен (обычные `pnpm test`
// идут без базы и проверяют чистую логику).
//
// ⚠️ ПОЧЕМУ ОДИН ФАЙЛ (замерено в CI 01.12): `getPayload` тянет за собой
// `pushDevSchema` — автосинхронизацию схемы в dev/CI. Два набора, инициализирующие
// Payload **параллельно** (vitest гоняет файлы в параллель), ломают друг другу
// DDL: второй push не находит ещё не созданную relations и падает с
// `relation "_events_v" already exists` (Postgres 42P07). Значит: инициализация
// Payload на набор — одна; второй набор в этом репозитории добавлять нельзя без
// разбора этого ограничения.
//
// ЧТО ПРОВЕРЯЕМ (всё, что нельзя увидеть в юнит-тестах):
//   • запись факта реально создаёт строку в БД и повторный запись того же
//     ключа **обновляет**, а не плодит дубли (иначе «спросили один раз»
//     превратится в «спросили и записали дважды»);
//   • `source` всегда `self`, `verifiedAt` всегда пуст — житель не может
//     сам назначить своему факту подтверждение;
//   • значение проверяется по реестру вопросов (в БД не попадает мусор);
//   • удаление профиля убирает **и факты, и запись посетителя**;
//   • вопрос, на который уже есть ответ, повторно не задаётся;
//   • адрес, который принимает форма, РЕАЛЬНО сохраняется — то есть запись не
//     падает 500-кой. Раньше поле `email` проверял встроенный `validations.email`
//     Payload'а (только ASCII-домен), и адрес вроде `иван@вмалмыже.рф` проходил
//     форму, а запись ронялась ValidationError'ом;
//   • у поля — наше правило, а не встроенное Payload'а: иначе расхождение
//     вернётся вместе с обновлением Payload'а.
const DB = process.env.DATABASE_URL

const IDN_EMAIL = 'иван@вмалмыже.рф'
const ASCII_EMAIL = 'test-notify-ascii@example.invalid'

/** Адрес, прошедший нашу проверку, — иначе тест падал бы не там, где надо. */
const emailOf = (raw: string): string => {
  const email = normalizeEmail(raw)
  if (!email) throw new Error(`адрес не проходит нашу проверку: ${raw}`)
  return email
}

describe.skipIf(!DB)('против настоящей БД', () => {
  let payload: Awaited<ReturnType<typeof getPayload>>
  const SUB = 'test-sub-facts-1'

  const clearSubscriber = async (email: string): Promise<void> => {
    await payload.delete({
      collection: 'subscribers',
      where: { email: { equals: email } },
      overrideAccess: true,
    })
  }

  beforeAll(async () => {
    payload = await getPayload({ config })
    // Чистая подложка: коллекция новая, но вдруг осталась от прошлого прогона.
    await deleteProfile(payload, SUB)
    await clearSubscriber(IDN_EMAIL)
    await clearSubscriber(ASCII_EMAIL)
  }, 120_000)

  afterAll(async () => {
    await deleteProfile(payload, SUB)
    await clearSubscriber(IDN_EMAIL)
    await clearSubscriber(ASCII_EMAIL)
    await payload.destroy?.()
  }, 60_000)

  describe('сбор фактов о жителе', () => {
    it('записывает факт и создаёт строку', async () => {
      const res = await upsertFact(payload, SUB, { key: 'benefit_category', value: 'veteran' })
      expect(res.ok).toBe(true)

      const facts = await loadFacts(payload, SUB)
      expect(facts).toHaveLength(1)
      expect(facts[0]!.factKey).toBe('benefit_category')
      expect(facts[0]!.value).toBe('veteran')
      expect(facts[0]!.source).toBe(FACT_SOURCE_SELF)
      expect(facts[0]!.verifiedAt ?? null).toBeNull()
    }, 30_000)

    it('повторный ответ того же вопроса обновляет, а не добавляет', async () => {
      await upsertFact(payload, SUB, { key: 'benefit_category', value: 'none' })
      const facts = await loadFacts(payload, SUB)
      expect(facts).toHaveLength(1)
      expect(facts[0]!.value).toBe('none')
    }, 30_000)

    it('дубли от гонки сводятся к одной строке', async () => {
      // У `visitor-facts` нет уникального ограничения на пару (`esaSub`,
      // `factKey`) — в отличие от `visitors.esaSub`, где `unique: true` стоит.
      // Два одновременных запроса одного факта поэтому оставляют две строки.
      // Проверяем, что код это чинит: и чтение, и следующая запись.
      await payload.create({
        collection: 'visitor-facts',
        // Имена полей — из владельца (`fields/visitorFacts.ts`): этот набор
        // пишет строку мимо серверного пути, и он должен ложиться ровно в те
        // колонки, которые объявлены в коллекции (промт КАРМАНА #1211, хвост
        // раунда).
        data: {
          [ESA_SUB_FIELD]: SUB,
          [VISITOR_FACT_KEY_FIELD]: 'benefit_category',
          [VISITOR_FACT_VALUE_FIELD]: 'veteran',
          [VISITOR_FACT_SOURCE_FIELD]: FACT_SOURCE_SELF,
        },
        overrideAccess: true,
      })

      const raw = await payload.find({
        collection: 'visitor-facts',
        where: { esaSub: { equals: SUB } },
        limit: 50,
        overrideAccess: true,
      })
      expect(raw.docs.length).toBeGreaterThan(1)

      // Чтение отдаёт одну строку на вопрос — в профиле факт не дублируется.
      const facts = await loadFacts(payload, SUB)
      expect(facts.filter((f) => f.factKey === 'benefit_category')).toHaveLength(1)

      // Следующая запись убирает лишние строки из базы.
      await upsertFact(payload, SUB, { key: 'benefit_category', value: 'none' })
      const after = await payload.find({
        collection: 'visitor-facts',
        where: { esaSub: { equals: SUB } },
        limit: 50,
        overrideAccess: true,
      })
      expect(after.docs).toHaveLength(1)
      expect(after.docs[0]!.value).toBe('none')
    }, 30_000)

    it('мусор в значении не попадает в БД', async () => {
      const res = await upsertFact(payload, SUB, { key: 'children_count', value: 'много' })
      expect(res.ok).toBe(false)
      const facts = await loadFacts(payload, SUB)
      expect(facts.map((f) => f.factKey)).toEqual(['benefit_category'])
    }, 30_000)

    it('две ПАРАЛЛЕЛЬНЫЕ записи одного вопроса оставляют одну строку', async () => {
      // ⚠️ Гонка, а не готовый дубль (промт КАРМАНА #1188, замер 04.12).
      // У `visitor-facts` нет уникального ограничения на пару (`esaSub`,
      // `factKey`), поэтому без очереди записи обе не находили строку и обе
      // создавали свою: замерено на живой БД — десять одновременных записей
      // дали по ДВЕ строки на вопрос (5 пар × 2 строки).
      //
      // Пар пять, а не одна: при одной паре запросы иногда выполняются
      // последовательно (пул БД отдаёт соединение по очереди), и гонка не
      // воспроизводится — то есть проверка была бы зелёной и без правки.
      // Десять одновременных записей гонку воспроизводят устойчиво.
      const subs = Array.from({ length: 5 }, (_, i) => `test-sub-race-${i}`)
      await Promise.all(subs.map((sub) => deleteProfile(payload, sub)))

      await Promise.all(
        subs.flatMap((sub) => [
          upsertFact(payload, sub, { key: 'children_count', value: 3 }),
          upsertFact(payload, sub, { key: 'children_count', value: 3 }),
        ]),
      )

      for (const sub of subs) {
        const rows = await payload.find({
          collection: 'visitor-facts',
          where: { esaSub: { equals: sub } },
          limit: 50,
          overrideAccess: true,
        })
        // Одна строка на вопрос — дублей нет.
        expect(rows.docs).toHaveLength(1)
        expect(rows.docs[0]!.value).toBe('3')
      }

      await Promise.all(subs.map((sub) => deleteProfile(payload, sub)))
    }, 30_000)

    it('неизвестный вопрос не принимается', async () => {
      const res = await upsertFact(payload, SUB, { key: 'зарплата', value: '100' })
      expect(res.ok).toBe(false)
    }, 30_000)

    it('на заданный вопрос повторно не спрашиваем', async () => {
      const facts = await loadFacts(payload, SUB)
      // Функция спрашивает о ВОПРОСАХ, а не о строках базы: слой отдаёт свои
      // ключи (промт КАРМАНА #1211, хвост раунда).
      const missing = missingFactKeys(facts.map((f) => ({ key: f.factKey })))
      expect(missing).not.toContain('benefit_category')
      expect(missing).toContain('children_count')
    })

    it('удаление профиля убирает и факты, и запись посетителя', async () => {
      await payload.create({
        collection: 'visitors',
        data: { esaSub: SUB },
        overrideAccess: true,
      })

      await deleteProfile(payload, SUB)

      expect(await loadFacts(payload, SUB)).toHaveLength(0)
      const visitors = await payload.find({
        collection: 'visitors',
        where: { esaSub: { equals: SUB } },
        limit: 1,
        overrideAccess: true,
      })
      expect(visitors.docs).toHaveLength(0)
    }, 30_000)
  })

  describe('правило адреса подписчика', () => {
    it('адрес с кириллическим доменом сохраняется — запись не падает', async () => {
      const email = emailOf(IDN_EMAIL)
      expect(email).toBe(IDN_EMAIL)

      const created = await payload.create({
        collection: 'subscribers',
        data: { email, status: 'pending', tokenHash: 'a'.repeat(64), source: 'test' },
        overrideAccess: true,
      })
      expect(created.id).toBeDefined()

      const found = await payload.find({
        collection: 'subscribers',
        where: { email: { equals: IDN_EMAIL } },
        limit: 1,
        overrideAccess: true,
      })
      expect(found.docs).toHaveLength(1)
    }, 30_000)

    it('обычный адрес сохраняется, как и раньше', async () => {
      const created = await payload.create({
        collection: 'subscribers',
        data: {
          email: emailOf(ASCII_EMAIL),
          status: 'pending',
          tokenHash: 'b'.repeat(64),
          source: 'test',
        },
        overrideAccess: true,
      })
      expect(created.id).toBeDefined()
    }, 30_000)

    it('у поля — наше правило, а не встроенное правило Payload', () => {
      const collection = payload.config.collections.find((c) => c.slug === 'subscribers')
      const field = collection?.fields.find((f) => 'name' in f && f.name === 'email')
      const validate = field && 'validate' in field ? field.validate : undefined
      expect(validate).toBe(emailFieldRule)
    })
  })

  // Гонка по ключу идемпотентности `source.vkPostId`. Настоящая ошибка Payload'а
  // приходит классом `ValidationError` — тем же, что и отказ проверки поля, —
  // поэтому «уже есть» и «поле негодно» приходится различать по содержимому
  // `data.errors`. Здесь проверяем это на живой БД, а не по памяти.
  //
  // ⚠️ И путь, и имена полей берём из владельца (`fields/postSource.ts`):
  // контракт здесь — ПУТЬ `source.vkPostId`, а путь надо проверить на живом
  // Payload, а не только в типах (пункт в `docs/PENDING_FOLLOWUPS.md`, раунд
  // #1232). Отбор по неизвестному пути Payload отвергает проверкой пути
  // запроса — то есть такой путь проверить можно только на живой схеме.
  describe('приёмник: ключ идемпотентности', () => {
    const VK = 'test-vk-480-1'

    const clearPost = async (): Promise<void> => {
      await payload.delete({
        collection: 'posts',
        where: postSourceVkPostIdWhere(VK),
        overrideAccess: true,
      })
    }

    beforeAll(async () => {
      await clearPost()
      await fs.rm(MEDIA_DIR, { recursive: true, force: true })
    }, 30_000)

    afterAll(async () => {
      await clearPost()
    }, 30_000)

    it('отказ по уникальному индексу узнаётся, а отказ проверки поля — нет', async () => {
      await payload.create({
        collection: 'posts',
        data: {
          title: 'Проба #480',
          source: {
            [POST_SOURCE_VK_POST_ID_FIELD]: VK,
            [POST_SOURCE_URL_FIELD]: 'https://example.invalid/1',
          },
        },
        overrideAccess: true,
      })

      let caught: unknown = null
      try {
        await payload.create({
          collection: 'posts',
          data: {
            title: 'Проба #480 дубль',
            source: {
              [POST_SOURCE_VK_POST_ID_FIELD]: VK,
              [POST_SOURCE_URL_FIELD]: 'https://example.invalid/2',
            },
          },
          overrideAccess: true,
        })
      } catch (error) {
        caught = error
      }

      expect(caught).not.toBeNull()
      // Тот же класс, что и у отказа проверки поля, — различаются только данными.
      expect(caught).toBeInstanceOf(ValidationError)
      expect(isUniqueViolation(caught, 'posts')).toBe(true)
      expect(isUniqueViolation(caught, 'subscribers')).toBe(false)
    }, 30_000)

    it('гонка: пост, созданный параллельным запросом, обновляется — приём не падает', async () => {
      // Пост уже есть (как будто его создал параллельный запрос), а наша
      // попытка создать его снова упрётся в уникальный индекс. Приёмник должен
      // обновить существующий пост, а не упасть.
      const data = buildPostData({
        title: 'Гонка #480',
        text: 'Текст поста',
        postKey: VK,
        originUrl: 'https://example.invalid/1',
        publish: false,
        videos: [],
        mediaIds: [],
      })

      const outcome = await writePost(payload, { existing: undefined, data, publish: false, mediaIds: [] })

      expect(outcome.kind).toBe('updated')
      const found = await findExistingPost(payload, VK)
      expect(found?.id).toBe(outcome.id)
    }, 30_000)

    // ⚠️ Проверка ПУТИ на живой схеме (промт КАРМАНА #1239). Пункт в
    // `docs/PENDING_FOLLOWUPS.md` (раунд #1232) называл три причины, по
    // которым этот контракт не закрыли тогда; первая из них — «путь надо
    // проверить на живом Payload, а не только в типах». В типах путь
    // `source.vkPostId` — просто строка, а на живой схеме отбор по
    // НЕИЗВЕСТНОМУ пути Payload отвергает проверкой пути запроса. То есть
    // этот тест — единственное место, где путь из владельца проверяется по
    //-настоящему.
    it('путь владельца — живой путь Payload: пост находится по ключу идемпотентности', async () => {
      const KEY = 'test-vk-path-1239'
      await payload.delete({
        collection: 'posts',
        where: postSourceVkPostIdWhere(KEY),
        overrideAccess: true,
      })

      const created = await payload.create({
        collection: 'posts',
        data: {
          title: 'Проба пути',
          source: {
            [POST_SOURCE_VK_POST_ID_FIELD]: KEY,
            [POST_SOURCE_URL_FIELD]: 'https://example.invalid/path',
          },
        },
        overrideAccess: true,
      })

      const found = await payload.find({
        collection: 'posts',
        where: postSourceVkPostIdWhere(KEY),
        limit: 1,
        overrideAccess: true,
      })
      expect(found.docs.map((d) => d.id)).toEqual([created.id])
      expect(found.docs[0]?.source?.sourceUrl).toBe('https://example.invalid/path')

      await payload.delete({
        collection: 'posts',
        where: postSourceVkPostIdWhere(KEY),
        overrideAccess: true,
      })
    }, 30_000)

    it('откат медиа убирает и запись, и файл', async () => {
      // Крошечный PNG: Payload нарежет из него размеры (thumbnail/card/wide).
      const png = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
        'base64',
      )
      const media = await payload.create({
        collection: 'media',
        data: { alt: 'Проба #480' },
        file: { data: png, mimetype: 'image/png', name: 'probe-480.png', size: png.length },
        overrideAccess: true,
      })

      await discardMedia(payload, [media.id])

      const left = await payload.find({
        collection: 'media',
        where: { id: { equals: media.id } },
        limit: 1,
        overrideAccess: true,
      })
      expect(left.docs).toHaveLength(0)

      // Файл с диска тоже убран: мусор в медиатеке — это не только строка в БД.
      const files = await fs.readdir(MEDIA_DIR).catch(() => [])
      expect(files).toHaveLength(0)
    }, 30_000)
  })

  // Отбор опубликованных по слагам (разбор #507). Раньше условие «опубликован»
  // было дописано в вызывающем (`findPostBySlug`) вторым текстом, а теперь его
  // даёт хелпер (`lib/published.ts` → `publishedWhere`). Поведение не должно
  // измениться: черновик по слагам не находится, опубликованный — находится.
  describe('лента: пост по слагам', () => {
    const SLUG = 'proba-507-slag'

    const clearPosts = async (): Promise<void> => {
      await payload.delete({
        collection: 'posts',
        where: { slug: { equals: SLUG } },
        overrideAccess: true,
      })
    }

    beforeAll(async () => {
      await clearPosts()
    }, 30_000)

    afterAll(async () => {
      await clearPosts()
    }, 30_000)

    it('черновик по слагам не находится, опубликованный — находится', async () => {
      const draft = await payload.create({
        collection: 'posts',
        data: { title: 'Проба #507', slug: SLUG, _status: 'draft' },
        overrideAccess: true,
      })

      expect(await findPostBySlug(SLUG)).toBeNull()

      await payload.update({
        collection: 'posts',
        id: draft.id,
        data: { _status: 'published' },
        overrideAccess: true,
      })

      const found = await findPostBySlug(SLUG)
      expect(found?.slug).toBe(SLUG)
    }, 30_000)
  })

  // Токен подписчика (разбор #498): поворот токена под новое письмо не должен
  // убивать ссылку из ПРЕЖНЕГО письма — иначе отказ SMTP ломал подтверждение
  // безвозвратно.
  describe('подписка: откат токена после неудачной отправки', () => {
    const EMAIL = 'test-notify-token-498@example.invalid'

    beforeAll(async () => {
      await payload.delete({
        collection: 'subscribers',
        where: { email: { equals: EMAIL } },
        overrideAccess: true,
      })
    }, 30_000)

    afterAll(async () => {
      await payload.delete({
        collection: 'subscribers',
        where: { email: { equals: EMAIL } },
        overrideAccess: true,
      })
    }, 30_000)

    it('после отката ссылка из первого письма снова работает', async () => {
      const firstToken = mintToken()
      const firstHash = hashToken(firstToken)

      const created = await payload.create({
        collection: 'subscribers',
        data: { email: EMAIL, status: 'pending', tokenHash: firstHash, source: 'test' },
        overrideAccess: true,
      })

      // Повторная заявка: токен поворачивается под новое письмо.
      const secondToken = mintToken()
      await payload.update({
        collection: 'subscribers',
        id: created.id,
        data: { tokenHash: hashToken(secondToken) },
        overrideAccess: true,
      })

      // Письмо не ушло — откатываем токен.
      const restored = await restoreSubscriberToken(payload, created.id, firstHash)
      expect(restored).toBe(true)

      const row = await payload.find({
        collection: 'subscribers',
        where: { email: { equals: EMAIL } },
        limit: 1,
        overrideAccess: true,
      })
      expect(row.docs[0]?.tokenHash).toBe(firstHash)

      // Ссылка из ПЕРВОГО письма снова находится по своему токену.
      const byToken = await findSubscriberByToken(payload, firstToken)
      expect(byToken?.id).toBe(created.id)
    }, 30_000)
  })
})
