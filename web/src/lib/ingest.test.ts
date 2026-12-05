import { describe, expect, it, vi } from 'vitest'

import {
  buildContent,
  buildPostData,
  buildUpdateData,
  discardMedia,
  findExistingPost,
  gatewayKeyFromHeaders,
  isPublished,
  normalizeDate,
  normalizeRubric,
  normalizeVideos,
  secretMatches,
  writePost,
  type ExistingPost,
  type MediaStore,
  type PostFinder,
  type PostStore,
} from './ingest'

// Тесты по следам двух багов вМалмыже (03.08), проехавших через зелёные lint и
// typecheck: публикация через `draft:false` и publish у любого держателя ключа.

const base = {
  title: 'Заголовок',
  text: 'Первый абзац.\nВторой абзац.\nТретий абзац.',
  postKey: '-1_2',
  originUrl: 'https://vk.com/wall-1_2',
  videos: [],
  mediaIds: [],
}

describe('публикация: _status, а не только draft', () => {
  it('publish=true проставляет _status: published', () => {
    expect(buildPostData({ ...base, publish: true })._status).toBe('published')
  })
  it('publish=false не проставляет _status — остаётся черновик', () => {
    expect(buildPostData({ ...base, publish: false })).not.toHaveProperty('_status')
  })
})

describe('ключ доставки из заголовков', () => {
  const headers = (map: Record<string, string>) => ({
    get: (name: string) => map[name.toLowerCase()] ?? null,
  })

  it('берёт X-Gateway-Key', () => {
    expect(gatewayKeyFromHeaders(headers({ 'x-gateway-key': 'настоящий' }))).toBe('настоящий')
  })

  it('берёт Authorization: Bearer', () => {
    expect(gatewayKeyFromHeaders(headers({ authorization: 'Bearer настоящий' }))).toBe('настоящий')
  })

  it('пустой X-Gateway-Key НЕ перекрывает валидный Bearer', () => {
    // ⚠️ Замер 01.12: заголовки равнозначны («X-Gateway-Key (или Bearer)»), а
    // читались через `??`, который срабатывает только на null. Пустой
    // заголовок — это '', то есть не null, и он перекрывал правильный ключ:
    // запрос отвечал 401.
    expect(gatewayKeyFromHeaders(headers({ 'x-gateway-key': '', authorization: 'Bearer настоящий' }))).toBe(
      'настоящий',
    )
    expect(gatewayKeyFromHeaders(headers({ 'x-gateway-key': '   ', authorization: 'Bearer настоящий' }))).toBe(
      'настоящий',
    )
  })

  it('пустой X-Gateway-Key без Bearer — ключа нет', () => {
    expect(gatewayKeyFromHeaders(headers({ 'x-gateway-key': '' }))).toBe('')
    expect(gatewayKeyFromHeaders(headers({}))).toBe('')
  })

  it('значение не подрезается и не переписывается — сравнение побайтовое', () => {
    expect(gatewayKeyFromHeaders(headers({ 'x-gateway-key': ' ключ ' }))).toBe(' ключ ')
    expect(secretMatches(gatewayKeyFromHeaders(headers({ 'x-gateway-key': ' ключ ' })), 'ключ')).toBe(false)
  })

  it('Bearer без ключа и не-Bearer схема — ключа нет', () => {
    expect(gatewayKeyFromHeaders(headers({ authorization: 'Bearer ' }))).toBe('')
    expect(gatewayKeyFromHeaders(headers({ authorization: 'Basic abc' }))).toBe('Basic abc')
  })
})

describe('право публиковать отделено от права присылать', () => {
  it('пустой или чужой секрет не даёт права', () => {
    expect(secretMatches('', 'настоящий')).toBe(false)
    expect(secretMatches('подделка', 'настоящий')).toBe(false)
  })
  it('ненастроенный секрет на сервере не пускает никого', () => {
    expect(secretMatches('что угодно', undefined)).toBe(false)
    expect(secretMatches('', undefined)).toBe(false)
  })
  it('верный секрет даёт право', () => {
    expect(secretMatches('настоящий', 'настоящий')).toBe(true)
  })
})

describe('даты: публикуем датой оригинала', () => {
  const date = '2026-07-31T09:20:00.000Z'
  it('без publishedAt подставляется дата новости, а не «сейчас»', () => {
    expect(buildPostData({ ...base, publish: true, date }).publishedAt).toBe(date)
  })
})

// ⚠️ Даты из тела запроса шли в коллекцию как есть: `vkPostId`, `sourceUrl` и
// `title` приёмник проверял, а `date`/`publishedAt` — нет. Мусорная дата
// доходила до поля типа `date`, проверка поля её отвергала — и весь приём
// падал с 500 без внятного ответа конвейеру.

describe('даты: принимаем только то, что разбирается как дата', () => {
  it('разбираемая дата проходит и НЕ переписывается', () => {
    expect(normalizeDate('2026-07-31T09:20:00.000Z')).toBe('2026-07-31T09:20:00.000Z')
    // Дата без времени остаётся датой: переписывание сдвинуло бы её на сутки
    // при разборе по часовому поясу.
    expect(normalizeDate('2026-07-31')).toBe('2026-07-31')
  })

  it('неразбираемая дата отвергается', () => {
    expect(normalizeDate('вчера')).toBeUndefined()
    expect(normalizeDate('2026-13-45')).toBeUndefined()
    expect(normalizeDate('')).toBeUndefined()
    expect(normalizeDate('   ')).toBeUndefined()
    expect(normalizeDate(null)).toBeUndefined()
    expect(normalizeDate(42)).toBeUndefined()
  })

  it('в запись поста не попадает дата, которую не разобрали', () => {
    const data = buildPostData({ ...base, publish: true, date: 'вчера', publishedAt: 'позавчера' })
    expect(data.date).toBeUndefined()
    expect(data.publishedAt).toBeUndefined()
  })

  it('битая publishedAt не мешает взять дату новости', () => {
    const date = '2026-07-31T09:20:00.000Z'
    const data = buildPostData({ ...base, publish: true, date, publishedAt: 'когда-нибудь' })
    expect(data.publishedAt).toBe(date)
  })
})

// ⚠️ «Разбирается как дата» у JavaScript шире, чем календарь (замер 03.12,
// промт КАРМАНА #935). Правило было «отвергается только то, что не разбирается
// как дата» — и под это правило попадали значения, датами НЕ являющиеся:
//
//   new Date('2026-02-30') → 2026-03-02T00:00:00.000Z   ← 30 февраля молча
//                                                            стал 2 марта
//   new Date('2026')      → 2026-01-01T00:00:00.000Z   ← год без дня
//   new Date('0')         → 1999-12-31T21:00:00.000Z   ← мусор, разобранный
//                                                            как «час» в UTC−3
//
// Всё это принималось, молча уезжало в базу (уже сдвинутым) и возвращало
// конвейеру 201 без единого предупреждения — то есть приёмник говорил «дата
// взята», а дата была не та.

describe('даты: дата — это календарная дата, а не «что умеет разобрать new Date»', () => {
  it('несуществующая календарная дата отвергается', () => {
    expect(normalizeDate('2026-02-30')).toBeUndefined()
    expect(normalizeDate('2026-02-30T10:00:00+03:00')).toBeUndefined()
    // Соседние валидные дни — чтобы правило не отвергало «лишнее».
    expect(normalizeDate('2026-02-28')).toBe('2026-02-28')
    expect(normalizeDate('2024-02-29')).toBe('2024-02-29') // високосный год
    expect(normalizeDate('2026-03-01')).toBe('2026-03-01')
  })

  it('год без дня — не дата', () => {
    expect(normalizeDate('2026')).toBeUndefined()
    expect(normalizeDate('July 2026')).toBeUndefined()
  })

  it('мусор, который new Date умеет разобрать, — не дата', () => {
    expect(normalizeDate('0')).toBeUndefined()
    expect(normalizeDate('1')).toBeUndefined()
  })

  // ⚠️ ГОД И ДЕНЬ, КОТОРЫХ В СТРОКЕ НЕТ (замер 03.12, промт КАРМАНА #1111).
  //
  // Правило «в строке есть и год, и день» было написано в коде, а проверялось
  // только «числ не меньше двух». Разница видна там, где год или день в строке
  // есть, а в разборе — нет:
  //
  //   new Date('2026-07') → 2026-07-01   ← день не назван: значение сводится к
  //                                         1 июля и уезжает в базу сдвинутым
  //   new Date('3.5')     → 2001-03-05   ← год не назван: значение сводится к
  //                                         5 марта 2001 года
  //
  // И то, и другое принималось, молча уезжало в базу и возвращало конвейеру 201
  // без единого предупреждения — то есть приёмник говорил «дата взята», а дата
  // была не та (тот же класс, что в #935).
  it('дата без названного дня или без названного года — не дата', () => {
    expect(normalizeDate('2026-07')).toBeUndefined()
    expect(normalizeDate('3.5')).toBeUndefined()
  })

  it('дата, где и год, и день названы, — принимается как прежде', () => {
    expect(normalizeDate('Jul 25 2026')).toBe('Jul 25 2026')
    expect(normalizeDate('07/25/2026')).toBe('07/25/2026')
    expect(normalizeDate('2026/07/25')).toBe('2026/07/25')
    expect(normalizeDate('1.5.2026')).toBe('1.5.2026')
  })

  // ⚠️ НЕСУЩЕСТВУЮЩАЯ ДАТА В НЕ-ISO ЗАПИСИ (промт КАРМАНА #1397, замер 05.12).
  //
  // Проверка существования календарной даты — общая (`lib/datetime.ts` →
  // `calendarDateExists`) — стояла ТОЛЬКО на ISO-записи. В остальных записях её
  // не было, а разбор V8 умеет ПЕРЕКАТИТЬ дату в следующий месяц:
  //
  //   new Date('2/30/2026')   → 2026-03-02   ← 30 февраля молча стал 2 марта
  //   new Date('2026/02/30')  → 2026-03-02   ← то же
  //
  // Дальше сдвиг был МОЛЧАЛИВЫМ: правило «год и день названы в строке» находило
  // в строке «2» (это месяц по замыслу!) как день, а «2026» как год — месяц не
  // был назван ни словом, ни числом, и правило этого не замечало. Пост
  // принимался, дата уезжала в бату сдвинутой на два дня, а конвейер получал
  // 201 без единого предупреждения — ровно тот класс, что закрывали для
  // ISO-записи в #935.
  //
  // Таблица примеров — и отвергаемые, и принимаемые: правило должно знать все
  // формы, а не одну.
  it('несуществующая календарная дата отвергается в ЛЮБОЙ записи, а не только в ISO', () => {
    // Перекат в следующий месяц: месяц в строке не назван — после переката это
    // март, а «3» в строке нет.
    expect(normalizeDate('2/30/2026')).toBeUndefined()
    expect(normalizeDate('2026/02/30')).toBeUndefined()
    // Тот же перекат, но с другим числом дня: месяц назван (март по разбору), а
    // день после переката в строке не тот — отвергается и раньше.
    expect(normalizeDate('2/31/2026')).toBeUndefined()
    expect(normalizeDate('4/31/2026')).toBeUndefined()
    expect(normalizeDate('6/31/2026')).toBeUndefined()
    expect(normalizeDate('9/31/2026')).toBeUndefined()
    expect(normalizeDate('11/31/2026')).toBeUndefined()
    // 29 февраля — только в високосном году.
    expect(normalizeDate('2/29/2025')).toBeUndefined()
    expect(normalizeDate('2/29/2026')).toBeUndefined()
    // Та же запись в ISO — как было.
    expect(normalizeDate('2026-02-30')).toBeUndefined()
  })

  it('настоящие даты из тех же записей принимаются как прежде', () => {
    // Соседи отвергнутых: правило не должно отвергать «лишнее».
    expect(normalizeDate('2/28/2026')).toBe('2/28/2026')
    expect(normalizeDate('2/29/2024')).toBe('2/29/2024') // високосный год
    expect(normalizeDate('3/1/2026')).toBe('3/1/2026')
    expect(normalizeDate('4/30/2026')).toBe('4/30/2026')
    expect(normalizeDate('12/31/2026')).toBe('12/31/2026')
    // Записи, где месяц назван числом рядом с днём и годом.
    expect(normalizeDate('7/25/2026')).toBe('7/25/2026')
    expect(normalizeDate('12/25/12')).toBe('12/25/12')
    expect(normalizeDate('1/5/01')).toBe('1/5/01')
    expect(normalizeDate('Jul 25 26')).toBe('Jul 25 26')
    expect(normalizeDate('Jan 1 01')).toBe('Jan 1 01')
  })

  // ⚠️ ГОД, КОТОРЫЙ В СТРОКЕ НЕ НАЗВАН (промт КАРМАНА #1145).
  //
  // Год искался как число, равное году разбора, — вместе с двузначной формой
  // (`год % 100`). Но когда года в строке нет, V8 подставляет 2001 год, а
  // `2001 % 100 === 1` — это ровно число января. И «годом» оказывалось число
  // МЕСЯЦА: «1.5» (5 января, год не назван) принималось как дата с годом и
  // уезжало в бату как 5 января 2001 года — молча, без предупреждения
  // конвейеру (тот же класс, что в #935 и #1111).
  it('дата без названного года — не дата, даже когда месяц — первое число', () => {
    expect(normalizeDate('1.5')).toBeUndefined()
    expect(normalizeDate('1/12')).toBeUndefined()
    expect(normalizeDate('1-31')).toBeUndefined()
    expect(normalizeDate('1.1')).toBeUndefined()
  })

  // Обратная сторона правила: год и месяц могут совпадать ЗНАЧЕНИЕМ («12/25/12»
  // — декабрь 2012-го) — и это дата, если в строке это РАЗНЫЕ числа. Месяц,
  // названный словом, числом не назван вовсе: «Jul 25 26» — 25 июля 2026-го.
  it('год, совпавший с месяцем значением, — принимается, если в строке это разные числа', () => {
    expect(normalizeDate('12/25/12')).toBe('12/25/12')
    expect(normalizeDate('1/5/01')).toBe('1/5/01')
    expect(normalizeDate('Jul 25 26')).toBe('Jul 25 26')
    expect(normalizeDate('Jan 1 01')).toBe('Jan 1 01')
  })

  it('настоящие даты принимаются и НЕ переписываются', () => {
    expect(normalizeDate('2026-07-31T09:20:00.000Z')).toBe('2026-07-31T09:20:00.000Z')
    expect(normalizeDate('2026-07-31')).toBe('2026-07-31')
    expect(normalizeDate('2026-07-31T09:20:00+03:00')).toBe('2026-07-31T09:20:00+03:00')
    // Месяц и день одной цифрой — конвейер так присылает.
    expect(normalizeDate('2026-7-5')).toBe('2026-7-5')
  })

  // Правило строгое НЕ ко всему подряд: запись в другой форме, но с годом и
  // днём, — это дата, и она принимается как прежде (контракт маршрута называет
  // формат ISO, но отвергать всё прочее — значит ломать приём на ровном месте).
  it('дата в другой записи, но с годом и днём, — принимается', () => {
    expect(normalizeDate('Jul 25 2026')).toBe('Jul 25 2026')
  })

  it('отвергнутая дата не попадает в запись поста — пост принимается без неё', () => {
    const data = buildPostData({ ...base, publish: true, date: '2026-02-30', publishedAt: '2026' })
    expect(data.date).toBeUndefined()
    expect(data.publishedAt).toBeUndefined()
  })
})

describe('рубрика', () => {
  it('известный slug принимается, неизвестный — warning и пусто', () => {
    const w: string[] = []
    expect(normalizeRubric('crafts', w)).toBe('crafts')
    expect(normalizeRubric('sport', w)).toBeUndefined()
    expect(w).toEqual(['unknown rubric: sport'])
  })
})

describe('медиа в тексте', () => {
  it('первое медиа — обложка, остальные встраиваются между абзацами узлами upload', () => {
    const content = buildContent(base.text, [], [10, 11, 12])
    const types = content.root.children.map((n) => n.type)
    expect(types.filter((t) => t === 'upload')).toHaveLength(2)
    expect(types[0]).toBe('paragraph')
    const uploads = content.root.children.filter((n) => n.type === 'upload') as unknown as {
      value: number
      relationTo: string
    }[]
    expect(uploads.map((u) => u.value)).toEqual([11, 12])
    expect(uploads[0].relationTo).toBe('media')
  })
  it('без текста, видео и медиа content не строится', () => {
    expect(buildPostData({ ...base, text: '', publish: false }).content).toBeUndefined()
  })
})

describe('видео', () => {
  it('ссылка на плеер становится узлом link в конце', () => {
    const content = buildContent('Текст.', [{ url: 'https://vk.com/video-1_2', title: 'Ролик' }])
    const last = content.root.children.at(-1) as unknown as { children: { type: string; fields?: { url?: string } }[] }
    expect(last.children.find((c) => c.type === 'link')?.fields?.url).toBe('https://vk.com/video-1_2')
  })
  it('мусорные ссылки отбрасываются с warning, лимит 5', () => {
    const w: string[] = []
    const videos = normalizeVideos(['javascript:1', ...Array(6).fill('https://vk.com/video-1_1')], w)
    expect(videos).toHaveLength(5)
    expect(w[0]).toMatch(/invalid url/)
    expect(w.at(-1)).toMatch(/truncated/)
  })

  // ⚠️ НЕ-СТРОКА В ЗАГОЛОВКЕ (промт КАРМАНА #920, замер 03.12). Заголовок
  // приходит из тела запроса, то есть его задаёт конвейер, а тип его не
  // проверял. Раньше значение клалось как есть, и падение случалось позже и
  // в другом месте — при сборке документа поста:
  //
  //   normalizeVideos([{ url, title: 123 }]) → [{ url, title: 123 }]
  //   buildContent('Текст', videos)        → TypeError: title?.trim is not a function
  //
  // То есть приёмник отвечал 500 вместо принятого поста. Теперь не-строка —
  // это «заголовка нет»: видео остаётся (адрес проверен), а в warnings
  // уходит строка по образцу «video N: invalid url».
  it('не-строковый заголовок не роняет приём: видео остаётся, заголовок — нет', () => {
    const w: string[] = []
    const videos = normalizeVideos([{ url: 'https://vk.com/video-1_2', title: 123 } as never], w)
    expect(videos).toHaveLength(1)
    expect(videos[0]?.url).toBe('https://vk.com/video-1_2')
    expect(videos[0]?.title).toBeUndefined()
    expect(w[0]).toMatch(/invalid title/)
  })

  it('сборка документа поста на не-строковом заголовке не падает', () => {
    const w: string[] = []
    const videos = normalizeVideos([{ url: 'https://vk.com/video-1_2', title: 123 } as never], w)
    expect(() => buildContent('Текст поста.', videos)).not.toThrow()
    const content = buildContent('Текст поста.', videos)
    const last = content.root.children.at(-1) as unknown as {
      children: { type: string; children?: { text?: string }[] }[]
    }
    const link = last.children.find((c) => c.type === 'link')
    expect(link?.children?.[0]?.text).toBe('смотреть во ВКонтакте')
  })

  it('строковый заголовок ведёт себя как прежде', () => {
    const w: string[] = []
    const videos = normalizeVideos([{ url: 'https://vk.com/video-1_2', title: 'Ролик' }], w)
    expect(videos[0]?.title).toBe('Ролик')
    expect(w).toEqual([])
  })
})

describe('поиск принятого поста: читаем запись, а не её версии (G320)', () => {
  // Фейк вместо payload: запоминает аргументы запроса и отдаёт то, что лежало бы
  // в основной таблице. Версии он не знает вовсе — в этом и смысл проверки.
  const finderReturning = (docs: ExistingPost[]) => {
    const calls: Record<string, unknown>[] = []
    return {
      calls,
      payload: {
        find: async (args: Record<string, unknown>) => {
          calls.push(args)
          return { docs }
        },
      } as unknown as PostFinder,
    }
  }

  it('запрос уходит БЕЗ draft — иначе вернутся версии, а не запись', async () => {
    const { calls, payload } = finderReturning([])
    await findExistingPost(payload, '-1_2')

    expect(calls).toHaveLength(1)
    // Именно отсутствие ключа, а не draft: false: с `draft: true` payload читает
    // таблицу версий, и _status приходит от последнего черновика.
    expect('draft' in calls[0]!).toBe(false)
    expect(calls[0]).toMatchObject({
      collection: 'posts',
      where: { 'source.vkPostId': { equals: '-1_2' } },
      limit: 1,
    })
  })

  it('опубликованный пост с черновиком поверх остаётся защищённым', async () => {
    // Ровно та авария: запись опубликована, поверх неё сохранён черновик.
    // Чтение версий отдало бы _status: draft, и приёмник затёр бы публикацию.
    const { payload } = finderReturning([{ id: 7, _status: 'published' }])
    const found = await findExistingPost(payload, '-1_2')

    expect(found?._status).toBe('published')
    expect(isPublished(found!)).toBe(true)
  })

  it('черновик не защищён — его приёмник обновляет', async () => {
    const { payload } = finderReturning([{ id: 8, _status: 'draft' }])
    const found = await findExistingPost(payload, '-1_3')

    expect(isPublished(found!)).toBe(false)
  })

  it('ничего не найдено — undefined, пост будет создан', async () => {
    const { payload } = finderReturning([])
    expect(await findExistingPost(payload, '-1_4')).toBeUndefined()
  })
})

// Гонка по ключу идемпотентности `source.vkPostId`: два одинаковых запроса
// конвейера проходят проверку «есть ли такой пост» одновременно, и второй
// упирается в уникальный индекс. Раньше это уходило наружу (500 конвейеру и
// ретрай), хотя по контракту приёмника повтор того же vkPostId не дублирует,
// а обновляет.
const uniqueViolation = {
  name: 'ValidationError',
  message: 'The following field is invalid: ',
  data: {
    collection: 'posts',
    errors: [{ message: 'Value must be unique', path: null, tableName: 'posts' }],
  },
}

describe('запись поста: гонка по ключу идемпотентности', () => {
  const data = buildPostData({ ...base, publish: false })

  const store = (over: Partial<PostStore>): PostStore => ({
    find: async () => ({ docs: [] }),
    create: async () => ({ id: 1 }),
    update: async (args) => ({ id: args.id }),
    ...over,
  })

  it('пост создан — создан', async () => {
    const outcome = await writePost(store({}), {
      existing: undefined,
      data,
      publish: false,
      mediaIds: [],
    })
    expect(outcome).toEqual({ kind: 'created', id: 1 })
  })

  it('гонка: пост, созданный параллельным запросом, обновляется, а не роняет приём', async () => {
    const updated: number[] = []
    const outcome = await writePost(
      store({
        create: async () => {
          throw uniqueViolation
        },
        find: async () => ({ docs: [{ id: 42, _status: 'draft' }] }),
        update: async (args) => {
          updated.push(Number(args.id))
          return { id: args.id }
        },
      }),
      { existing: undefined, data, publish: false, mediaIds: [] },
    )

    expect(outcome).toEqual({ kind: 'updated', id: 42 })
    expect(updated).toEqual([42])
  })

  it('гонка: опубликованный параллельным запросом пост не трогаем', async () => {
    const outcome = await writePost(
      store({
        create: async () => {
          throw uniqueViolation
        },
        find: async () => ({ docs: [{ id: 42, _status: 'published' }] }),
      }),
      { existing: undefined, data, publish: false, mediaIds: [] },
    )

    expect(outcome).toEqual({ kind: 'skipped', id: 42 })
  })

  it('отказ не про уникальный индекс уходит наружу — молчать нельзя', async () => {
    const boom = new Error('база недоступна')
    await expect(
      writePost(
        store({
          create: async () => {
            throw boom
          },
        }),
        { existing: undefined, data, publish: false, mediaIds: [] },
      ),
    ).rejects.toThrow('база недоступна')
  })

  it('уникальный индекс, а поста нет — отказ уходит наружу', async () => {
    await expect(
      writePost(
        store({
          create: async () => {
            throw uniqueViolation
          },
        }),
        { existing: undefined, data, publish: false, mediaIds: [] },
      ),
    ).rejects.toBe(uniqueViolation)
  })

  it('опубликованный пост приёмник не трогает', async () => {
    const outcome = await writePost(store({}), {
      existing: { id: 7, _status: 'published' },
      data,
      publish: false,
      mediaIds: [],
    })
    expect(outcome).toEqual({ kind: 'skipped', id: 7 })
  })
})

describe('данные обновления поста', () => {
  const data = buildPostData({ ...base, publish: false })

  it('рубрика редактора не перезаписывается', () => {
    const update = buildUpdateData(data, { id: 1, rubric: 'culture' }, 'other', [])
    expect(update.rubric).toBeUndefined()
  })

  it('пустая рубрика дозаполняется', () => {
    const update = buildUpdateData(data, { id: 1 }, 'other', [])
    expect(update.rubric).toBe('other')
  })

  it('без новых медиа обложка и галерея не трогаются', () => {
    const update = buildUpdateData(data, { id: 1 }, undefined, [])
    expect(update.cover).toBeUndefined()
    expect(update.gallery).toBeUndefined()
  })

  it('с новыми медиа обложка и галерея ставятся', () => {
    // Данные поста уже собраны с медиа (buildPostData) — обновление их не теряет.
    const withMedia = buildPostData({ ...base, publish: false, mediaIds: [5, 6] })
    const update = buildUpdateData(withMedia, { id: 1 }, undefined, [5, 6])
    expect(update.cover).toBe(5)
    expect(update.gallery).toEqual([5, 6])
  })
})

describe('откат переложенных файлов', () => {
  it('медиа без поста удаляется', async () => {
    const deleted: number[] = []
    const media: MediaStore = {
      delete: async (args) => {
        deleted.push(args.id)
        return {}
      },
    }
    await discardMedia(media, [5, 6])
    expect(deleted).toEqual([5, 6])
  })

  it('неудачное удаление не роняет приём и видно в журнале', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const media: MediaStore = {
      delete: async () => {
        throw new Error('файл занят')
      },
    }
    await expect(discardMedia(media, [5])).resolves.toBeUndefined()
    expect(warn).toHaveBeenCalledOnce()
    warn.mockRestore()
  })
})
