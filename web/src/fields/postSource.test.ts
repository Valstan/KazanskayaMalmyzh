import { join, resolve } from 'node:path'
import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { Posts } from '../collections/Posts'
import {
  codeOf,
  fieldDeclarationOffenders,
  mentionsCollection,
  relPath,
  sourceFiles,
  writesFieldName,
  writesValue,
} from '../lib/testSupport'
import {
  INGEST_BODY_SOURCE_URL_KEY,
  INGEST_BODY_VK_POST_ID_KEY,
} from '../lib/ingest'

import {
  POST_SOURCE_GROUP_FIELD,
  POST_SOURCE_URL_FIELD,
  POST_SOURCE_VK_POST_ID_FIELD,
  POST_SOURCE_VK_POST_ID_PATH,
  postSourceGroupField,
  postSourceUrlOf,
  postSourceVkPostIdWhere,
} from './postSource'

// Группа «Источник (ВК)» поста — один источник (промт КАРМАНА #1239).
//
// ⚠️ БЫЛО. Группа `source` и оба её поля (`vkPostId`, `sourceUrl`) были
// объявлены руками прямо в коллекции `collections/Posts.ts`, а имена полей жили
// ещё и в рантайме руками:
//   • `vkPostId` — тело записи приёмника (`lib/ingest.ts` → `buildPostData`) и
//     ОТБОР поста по ключу идемпотентности (`lib/ingest.ts` →
//     `findExistingPost`, где это ПУТЬ `source.vkPostId`);
//   • `sourceUrl` — тело записи приёмника и чтение ссылки на оригинал в двух
//     местах (лента — `lib/posts.ts` → `toCard`, страница новости —
//     `app/(frontend)/news/[slug]/page.tsx`).
//
// ⚠️ ЧЕМ ЭТО ОПЛАЧЕНО. Здесь контракт — не имя, а ПУТЬ до поля, и разъезд у
// этого пути ДВУХРОДНЫЙ:
//   • ГРОМКИЙ: отбор по неизвестному пути Payload отвергает проверкой пути
//     запроса, то есть приёмник упал бы, а не создал бы дубль молча;
//   • МОЛЧАЛИВЫЙ: если тело записи напишет группу, которой в коллекции нет,
//     Payload тихо выбросит неизвестное свойство — ключ идемпотентности не
//     запишется, и повторная доставка конвейера создаст ДУБЛЬ поста.
//
// ⚠️ И ЭТО ЕЩЁ НЕ ВСЁ. Одноимённый ключ `vkPostId` в ТЕЛЕ ЗАПРОСА — контракт
// конвейера Сарафана, а не наш. Смешивать два контракта в одном модуле нельзя,
// поэтому ключи тела живут отдельно (`lib/ingest.ts` → `INGEST_BODY_*_KEY`), а
// поля — здесь. Сегодня значения совпадают, но это ДВА разных контракта:
// переименование поля не должно ломать приём, а переименование ключа тела —
// не должно менять коллекцию.
//
// Здесь проверяем и поведение (объявление прежнее, побайтно), и сторожа.

const SRC_ROOT = join(process.cwd(), 'src')

// ⚠️ ПРАВИЛО ЧТЕНИЯ — ИЗ ОБЩЕГО МЕСТА (промт КАРМАНА #1292). Раньше здесь были
// свои копии `codeOf` и `rel` — шестая и пятнадцатая копии одного и того же
// правила (см. `lib/testSupport.ts`). Копии разъехались: часть файлов читала
// исходник вместе с комментариями, часть — без, а три забыли нормализацию
// слешей в отчёте.

/**
 * Файлы, которые работают с коллекцией `posts`.
 *
 * ⚠️ Правило — ОДНО место (`lib/testSupport.ts` → `mentionsCollection`), и
 * знает ВСЕ виды кавычек. Раньше здесь стояла своя копия проверки, которая
 * знала только одинарные кавычки: файл, назвавший коллекцию в двойных
 * кавычках, выпадал из узкого правила целиком (промт КАРМАНА #1334).
 */
const isPostsFile = (file: string): boolean => mentionsCollection(codeOf(file), 'posts')

describe('группа «Источник (ВК)» поста', () => {
  it('прежнее: имена группы и полей — как были', () => {
    expect(POST_SOURCE_GROUP_FIELD).toBe('source')
    expect(POST_SOURCE_VK_POST_ID_FIELD).toBe('vkPostId')
    expect(POST_SOURCE_URL_FIELD).toBe('sourceUrl')
  })

  it('прежнее: путь до ключа идемпотентности — как был', () => {
    expect(POST_SOURCE_VK_POST_ID_PATH).toBe('source.vkPostId')
  })

  it('прежнее: отбор по ключу идемпотентности — как был', () => {
    expect(postSourceVkPostIdWhere('-1_2')).toEqual({ 'source.vkPostId': { equals: '-1_2' } })
  })

  it('прежнее: ссылка на оригинал читается из группы — как раньше', () => {
    expect(postSourceUrlOf({ source: { sourceUrl: 'https://vk.com/wall-1_2' } })).toBe('https://vk.com/wall-1_2')
    expect(postSourceUrlOf({ source: {} })).toBeNull()
    expect(postSourceUrlOf({ source: null })).toBeNull()
    expect(postSourceUrlOf({})).toBeNull()
  })

  it('прежнее: объявление группы — побайтно как было', () => {
    expect(postSourceGroupField()).toEqual({
      name: 'source',
      type: 'group',
      label: 'Источник (ВК)',
      admin: { position: 'sidebar' },
      fields: [
        {
          name: 'vkPostId',
          type: 'text',
          label: 'VK post ID',
          unique: true,
          index: true,
          admin: { description: 'Ключ идемпотентности приёмника — повторная доставка не создаёт дубль.' },
        },
        {
          name: 'sourceUrl',
          type: 'text',
          label: 'Ссылка на оригинал',
          validate: expect.any(Function),
        },
      ],
    })
  })

  it('прежнее: правило «ссылка на оригинал обязательна, если пост из ВК»', () => {
    const group = postSourceGroupField() as unknown as {
      fields: { name?: string; validate?: (value: unknown, args: unknown) => unknown }[]
    }
    const url = group.fields.find((f) => f.name === POST_SOURCE_URL_FIELD)
    const validate = url?.validate
    expect(validate).toBeDefined()
    // Пост из ВК — ссылка обязательна.
    expect(validate?.(undefined, { siblingData: { vkPostId: '-1_2' } })).toBe(
      'Для поста из ВК обязательна ссылка на оригинал.',
    )
    // Пост не из ВК — ссылка не нужна.
    expect(validate?.(undefined, { siblingData: {} })).toBe(true)
    // Пост из ВК, ссылка есть — всё в порядке.
    expect(validate?.('https://vk.com/wall-1_2', { siblingData: { vkPostId: '-1_2' } })).toBe(true)
  })

  it('коллекция объявляет группу хелпером и в прежнем порядке', () => {
    const fields = Posts.fields as { name?: string }[]
    expect(fields.map((f) => f.name)).toEqual([
      'title',
      'date',
      'rubric',
      'summary',
      'cover',
      'gallery',
      'content',
      'publishedAt',
      'slug',
      'source',
    ])
  })

  it('СТОРОЖ: в коллекции группа и её поля не объявляются руками', () => {
    // ⚠️ ПРАВИЛО — ИЗ ОБЩЕГО МЕСТА (промт КАРМАНА #1357). Копия правила
    // (`text.includes("name: 'поле'")`) знала ТОЛЬКО одну форму объявления —
    // одинарные кавычки: объявление в двойных или обратных проходило молча.
    const offenders = fieldDeclarationOffenders(
      readFileSync(join(SRC_ROOT, 'collections', 'Posts.ts'), 'utf8'),
      [POST_SOURCE_GROUP_FIELD, POST_SOURCE_VK_POST_ID_FIELD, POST_SOURCE_URL_FIELD],
      [postSourceGroupField],
    )
    expect(offenders).toEqual([])
  })
})

// ── Сторож: путь и имена — КОНТРАКТЫ, и в рантайме они руками не пишутся ────
//
// ⚠️ ЧЕТЫРЕ ПРАВИЛА, А НЕ ОДНО, И У НИХ РАЗНЫЕ ОБЛАСТИ.
//
// 1. ПУТЬ (`source.vkPostId`) — правило общее и строгое: путь не пишется руками
//    НИГДЕ, ни в одном исходнике. Даже владелец его ВЫВОДИТ из имени группы и
//    имени поля, а не пишет строкой: переименование любого из них меняет путь
//    согласованно.
//
// 2. ИМЯ ПОЛЯ `vkPostId` — в проекте встречается только в двух местах, и
//    места эти РАЗНЫЕ ПО СМЫСЛУ: владелец поля (`fields/postSource.ts`) и
//    владелец ключа тела запроса (`lib/ingest.ts` — внешний контракт
//    конвейера). Правило строгое и общее: ни один другой исходник не пишет
//    это имя руками.
//
// 3. ИМЯ ПОЛЯ `sourceUrl` — правило УЗКОЕ: `sourceUrl` есть и у фотоархива
//    (`lib/imageCredits.ts`), то есть запрещать его по всему проекту — значит
//    запрещать чужой код. Поэтому правило действует только в файлах, что
//    работают с коллекцией `posts`.
//
// 4. ИМЯ ГРУППЫ `source` — правило УЗКОЕ, по той же причине: `source` есть и
//    у факта о жителе (`fields/visitorFacts.ts`), и у подписчика
//    (`fields/subscribers.ts`). Общее правило запрещало бы чужие контракты.
//
// И в том, и в другом случае сторож смотрит КОД, а не комментарий
// (`lib/testSupport.ts` → `withoutComments`): упоминание имени поля в
// комментарии — это описание правила, а не его копия.

describe('сторож: контракт группы «Источник (ВК)» — один источник', () => {
  /** Разрешённые места — у каждого своя причина. */
  const FIELD_OWNER = resolve(SRC_ROOT, 'fields', 'postSource.ts')
  const BODY_OWNER = resolve(SRC_ROOT, 'lib', 'ingest.ts')

  it('путь до ключа идемпотентности руками не пишется нигде', () => {
    // Путь пишется строкой только в одном месте — и это место должно быть
    // владельцем. Отбор по неизвестному пути Payload отвергает проверкой пути
    // запроса, но путь, написанный руками в другом файле, разъехался бы с
    // объявлением тихо: тест поймал бы это, а приёмник — нет.
    //
    // ⚠️ Проверка — по ОБЩЕМУ правилу (`writesValue`): любой вид кавычек
    // ('…', "…", `…`). Своя копия знала только два вида, и обратные кавычки
    // пропускали (промт КАРМАНА #1334).
    const offenders = sourceFiles(SRC_ROOT)
      .filter((file) => !file.includes(`${join('src', 'migrations')}`))
      .filter((file) => writesValue(codeOf(file), POST_SOURCE_VK_POST_ID_PATH))
      .map((file) => relPath(file, SRC_ROOT))
    expect(offenders).toEqual([])
  })

  it('вне двух домов имя поля «ключ идемпотентности» руками не пишется', () => {
    // Дом поля — `fields/postSource.ts`; дом ключа тела запроса —
    // `lib/ingest.ts`. Третьего места быть не должно: иначе неизвестно, чьё
    // это имя — наше или конвейера.
    const allowed = new Set([FIELD_OWNER, BODY_OWNER])
    const offenders = sourceFiles(SRC_ROOT)
      .filter((file) => !file.includes(`${join('src', 'migrations')}`))
      .filter((file) => file !== resolve(SRC_ROOT, 'payload-types.ts'))
      .filter((file) => !allowed.has(file))
      .filter((file) => writesFieldName(codeOf(file), POST_SOURCE_VK_POST_ID_FIELD))
      .map((file) => relPath(file, SRC_ROOT))
    expect(offenders).toEqual([])
  })

  it('в файлах коллекции `posts` имя группы и имя поля «ссылка на оригинал» руками не пишутся', () => {
    // Множество «работающих с коллекцией» выводится из самого слага: файл,
    // который упоминает `posts`, работает с этой коллекцией.
    // Правило — ОДНО место (`lib/testSupport.ts` → `mentionsCollection`) и
    // знает все виды кавычек (промт КАРМАНА #1334).
    const allowed = new Set([FIELD_OWNER, BODY_OWNER])
    const offenders = sourceFiles(SRC_ROOT)
      .filter((file) => !file.includes(`${join('src', 'migrations')}`))
      .filter((file) => file !== resolve(SRC_ROOT, 'payload-types.ts'))
      .filter((file) => isPostsFile(file))
      .filter((file) => !allowed.has(file))
      .filter((file) =>
        [POST_SOURCE_GROUP_FIELD, POST_SOURCE_URL_FIELD].some((name) => writesFieldName(codeOf(file), name)),
      )
      .map((file) => relPath(file, SRC_ROOT))
    expect(offenders).toEqual([])
  })

  it('ключ тела запроса и имя поля — разные контракты, и живут в разных местах', () => {
    // Ключ тела запроса — внешний контракт конвейера Сарафана. Он не должен
    // быть тем же контрактом, что имя поля: связать их одним именем нельзя
    // (переименование поля не должно ломать приём, а переименование ключа —
    // не должно менять коллекцию).
    expect(INGEST_BODY_VK_POST_ID_KEY).toBe('vkPostId')
    expect(INGEST_BODY_SOURCE_URL_KEY).toBe('sourceUrl')

    // Владелец поля — ЛИСТ: он ничего не знает про ключ тела запроса.
    // Зависимость одна: приёмник → владелец поля, а не наоборот.
    const fieldCode = codeOf(FIELD_OWNER)
    expect(fieldCode.includes('INGEST_BODY_')).toBe(false)
    expect(fieldCode.includes(`'../lib/ingest'`)).toBe(false)

    // И коллекция про ключ тела тоже не знает: объявление группы — контракт
    // поля, а не контракт конвейера.
    const collectionCode = codeOf(join(SRC_ROOT, 'collections', 'Posts.ts'))
    expect(collectionCode.includes('INGEST_BODY_')).toBe(false)
  })
})
