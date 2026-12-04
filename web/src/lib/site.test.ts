import { readFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { generatePayloadCookie } from 'payload'
import { describe, expect, it } from 'vitest'

import { Users } from '../collections/Users'

import { sourceFiles } from './testSupport'
import { YEARS, yearsIndexDescription } from './years'

import {
  FEST_AFISHA_SOURCE_URL,
  FEST_DATE_HUMAN,
  FEST_DATE_HUMAN_PREP,
  FEST_DATE_ISO,
  FEST_DATE_SHORT,
  FEST_DATE_SHORT_YEAR,
  FEST_DATE_WEEKDAY,
  FEST_DATE_YEAR,
  FEST_THEME,
  GALLERY_ATTRIBUTION,
  NEXT_FEST_YEAR,
  ORG_PHONE_CARNIVAL,
  ORG_PHONE_TRADE,
  phoneLabelAscii,
  SESSION_COOKIE_PREFIX,
  SITE_URL,
} from './site'

// Дата праздника живёт в трёх формах: машинной (ISO), именительной (стоит
// отдельной репликой — «суббота, 25 июля 2026 · г. Малмыж») и предложной
// (внутри фразы — «Ярмарка в субботу … не состоялась»). Баг, из-за которого
// появились эти тесты: предложной формы не было вовсе, и в подвал каждой
// страницы подставлялась именительная — «Ярмарка суббота, 25 июля 2026 не
// состоялась». Когда назовут дату 2027 года, править придётся все три строки;
// тесты ловят, если поправили не все.

const MONTHS = [
  'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
  'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря',
]

describe('формы даты праздника не расходятся', () => {
  const [year, month, day] = FEST_DATE_ISO.split('-').map(Number)
  const humanDay = `${day} ${MONTHS[month - 1]}`

  it.each([
    ['именительная', FEST_DATE_HUMAN],
    ['предложная', FEST_DATE_HUMAN_PREP],
  ])('%s форма содержит день, месяц и год из FEST_DATE_ISO', (_name, value) => {
    expect(value).toContain(humanDay)
    expect(value).toContain(String(year))
  })
  it('формы называют один и тот же день недели', () => {
    const weekday = new Date(`${FEST_DATE_ISO}T12:00:00+03:00`).toLocaleDateString('ru-RU', {
      weekday: 'long',
      timeZone: 'Europe/Moscow',
    })
    // «суббота» → «суббот», чтобы совпало и с «в субботу» предложной формы.
    const stem = weekday.slice(0, -1)
    expect(FEST_DATE_HUMAN).toContain(stem)
    expect(FEST_DATE_HUMAN_PREP).toContain(stem)
  })

  // Ровно та подстановка, что была сломана: фраза с датой внутри. Проверяем
  // свойство формы, а не конкретный день недели: перенос праздника на другой
  // день не должен красить верный код.
  it('предложная форма встаёт внутрь фразы, именительная — нет', () => {
    expect(`Ярмарка ${FEST_DATE_HUMAN_PREP} не состоялась`).toMatch(/^Ярмарка в \S+ /)
    expect(FEST_DATE_HUMAN.startsWith('в ')).toBe(false)
  })
})

// ── Дата праздника: одна копия, а не девять (разбор #538) ─────────────────────
//
// ⚠️ ЧТО БЫЛО: `FEST_DATE_ISO` + две ручные формы (`FEST_DATE_HUMAN`,
// `FEST_DATE_HUMAN_PREP`) + ЕЩЁ ДЕВЯТЬ копий даты по текстам сайта — `layout.tsx`
// (три), `program/page.tsx` (два), `map/page.tsx`, `llms.txt/route.ts`, `seo.ts`
// (два). Возврат праздника (правка `FEST_DATE_ISO`, см. `AGENTS.md` §Режим сайта)
// увёл бы одни тексты на новую дату, а другие остались бы со старой — сайт
// показывал бы две разные даты праздника.
//
// Теперь `FEST_DATE_ISO` — единственный источник, остальные формы выводятся из
// него. Ниже — проверки, что вывод верный и что новая копия не появится.

const WEB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

/** Полная дата по-русски, написанная текстом. */
const DATE_IN_TEXT = /\d{1,2} (?:января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря) \d{4}/g

/** Файлы, где дата праздника обязана выводиться из `lib/site.ts`. */
const DATE_SOURCES = [
  'src/app/(frontend)/layout.tsx',
  'src/app/(frontend)/map/page.tsx',
  'src/app/(frontend)/page.tsx',
  'src/app/(frontend)/program/page.tsx',
  'src/app/(frontend)/_components/CancelNotice.tsx',
  'src/app/llms.txt/route.ts',
  'src/lib/seo.ts',
  // Сам файл с константами тоже под сторожем: сюда легко вписать дату «на
  // всякий случай», и она уедет в тексты без всякой выдачи.
  'src/lib/site.ts',
]

/** Разрешённые копии даты — с объяснением, почему они живут своим текстом. */
const ALLOWED_DATE_LITERALS: Record<string, string[]> = {
  'src/app/(frontend)/program/page.tsx': [
    // Описание КАРТИНКИ афиши: файл /decor/afisha-2026.jpg, и дата напечатана на
    // самом плакате. Меняется вместе с картинкой, а не с датой праздника.
    'Официальная афиша Ярмарки Казанской — 25 июля 2026',
  ],
  'src/lib/site.ts': [
    // Дата ОБЪЯВЛЕНИЯ об отмене — исторический факт («решение объявлено тогда-то»),
    // а не копия даты праздника: меняется вместе с новым объявлением, а не с
    // FEST_DATE_ISO. Поэтому она тут перечислена явно.
    '24 июля 2026',
  ],
}

/**
 * Строки, где год праздника уместен: афиша — это картинка и её файл, они меняются
 * вместе с плакатом, а не с датой праздника.
 */
const ALLOWED_YEAR_HINTS = ['афиша', 'afisha']

describe('дата праздника выводится из одного места', () => {
  it('FEST_DATE_ISO разбирается строго: дата существует', () => {
    expect(FEST_DATE_ISO).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(FEST_DATE_SHORT).toBe(`${Number(FEST_DATE_ISO.slice(8, 10))} ${MONTHS[Number(FEST_DATE_ISO.slice(5, 7)) - 1]} ${FEST_DATE_ISO.slice(0, 4)}`)
    expect(FEST_DATE_YEAR).toBe(FEST_DATE_ISO.slice(0, 4))
  })

  it('короткая форма — с годом и без, обе из той же даты', () => {
    expect(FEST_DATE_SHORT_YEAR).toBe(`${FEST_DATE_SHORT} года`)
  })

  it('день недели выводится из той же даты, во всех трёх формах', () => {
    const weekday = new Date(`${FEST_DATE_ISO}T12:00:00Z`).toLocaleDateString('ru-RU', { weekday: 'long' })
    expect(FEST_DATE_WEEKDAY.nom).toBe(weekday)
    expect(FEST_DATE_WEEKDAY.cap).toBe(weekday.charAt(0).toUpperCase() + weekday.slice(1))
    expect(FEST_DATE_WEEKDAY.acc).toContain(weekday.slice(0, -1))
    expect(FEST_DATE_HUMAN).toBe(`${FEST_DATE_WEEKDAY.nom}, ${FEST_DATE_SHORT}`)
    expect(FEST_DATE_HUMAN_PREP).toBe(`в ${FEST_DATE_WEEKDAY.acc}, ${FEST_DATE_SHORT_YEAR}`)
  })

  it.each(DATE_SOURCES)('в %s нет копии даты праздника', (file) => {
    const text = readFileSync(resolve(WEB_ROOT, file), 'utf8')
    const allowed = ALLOWED_DATE_LITERALS[file] ?? []
    const isComment = (line: string): boolean => /^\s*(\/\/|\/\*|\*|\{\/\*)/.test(line)
    // Построчно: дата в комментарии — это не текст сайта (как и год ниже).
    // Раньше проверка шла по всему файлу, и файл с константами (`lib/site.ts`)
    // нельзя было взять под сторож: его докстринг цитирует форматы даты.
    const unexpected = text
      .split(/\r?\n/)
      .filter((line) => !isComment(line))
      .filter((line) => {
        const hits = [...line.matchAll(DATE_IN_TEXT)].map((match) => match[0])
        return hits.some((hit) => !allowed.some((entry) => entry.includes(hit)))
      })
    expect(unexpected).toEqual([])
  })

  // Год праздника — та же копия, только короче: «Программа … — 2026» разъехалось
  // бы с датой так же, как полная дата. Ищем год, не примыкающий к буквам и
  // цифрам: «19июля2026» в ссылке на спеку — не дата праздника. Комментарии и
  // ISO-даты внутри кода не смотрим — это не текст сайта.
  it.each(DATE_SOURCES)('в %s нет копии года праздника', (file) => {
    const text = readFileSync(resolve(WEB_ROOT, file), 'utf8')
    const allowed = ALLOWED_DATE_LITERALS[file] ?? []
    const festYear = FEST_DATE_ISO.slice(0, 4)
    const yearPattern = new RegExp(`(?<![\\p{L}\\d])${festYear}(?![\\p{L}\\d-])`, 'u')
    const isComment = (line: string): boolean => /^\s*(\/\/|\/\*|\*|\{\/\*)/.test(line)
    const unexpected = text
      .split(/\r?\n/)
      .filter((line) => !isComment(line))
      .filter((line) => yearPattern.test(line))
      .filter((line) => !ALLOWED_YEAR_HINTS.some((hint) => line.toLowerCase().includes(hint)))
      // Разрешённая копия даты — с её годом: год в той же строке относится к
      // этой дате, а не к дате праздника.
      .filter((line) => !allowed.some((entry) => line.includes(entry)))
    expect(unexpected).toEqual([])
  })
})

// ── Год следующего праздника: одна константа, а не восемнадцать копий ─────────
//
// ⚠️ ЧТО БЫЛО: год «2027» был написан литералом в восемнадцати местах —
// тексты главной и шапки, страница о приватности, форма подписки, письмо и его
// тема, страница подтверждения, описание коллекции в админке, объявление об
// отмене. Места разъезжаются: чтобы поменять год, надо найти ВСЕ, а забытое
// место печатает старый год — и на сайте живут два разных года.
//
// Теперь год — следствие даты праздника (`NEXT_FEST_YEAR` в `lib/site.ts`).
// Сторож ниже не даёт литералу вернуться.

/** Файлы, где год следующего праздника обязан выводиться из `lib/site.ts`. */
const NEXT_YEAR_SOURCES = [
  'src/app/(frontend)/layout.tsx',
  'src/app/(frontend)/page.tsx',
  'src/app/(frontend)/privacy/page.tsx',
  'src/app/(frontend)/_components/NotifyForm.tsx',
  'src/app/api/notify/confirm/route.ts',
  'src/app/llms.txt/route.ts',
  'src/collections/Subscribers.ts',
  'src/lib/notify.ts',
  'src/lib/site.ts',
]

describe('год следующего праздника выводится из одного места', () => {
  it('год следующего праздника — следующий после текущего', () => {
    expect(NEXT_FEST_YEAR).toBe(String(Number(FEST_DATE_YEAR) + 1))
  })

  it.each(NEXT_YEAR_SOURCES)('в %s нет копии года следующего праздника', (file) => {
    const text = readFileSync(resolve(WEB_ROOT, file), 'utf8')
    const isComment = (line: string): boolean => /^\s*(\/\/|\/\*|\*|\{\/\*)/.test(line)
    const unexpected = text
      .split(/\r?\n/)
      .filter((line) => !isComment(line))
      .filter((line) => line.includes(NEXT_FEST_YEAR))
    expect(unexpected).toEqual([])
  })
})

describe('телефоны оргкомитета — один источник (разбор #905)', () => {
  // ⚠️ ПОЧЕМУ ТАК СТРОГО. Телефоны были написаны в четырёх местах (подвал,
  // FAQ на /program, машинный llms.txt, летопись годов), и правка одной копии
  // оставляла три другие со старым номером. Сведение к одному месту должно
  // дать ПОБАЙТНО прежний вывод — поэтому оба вида дефиса зафиксированы
  // явно: на сайте — неразрывный (U+2011), в текстовых файлах — обычный.
  it('подпись на сайте — неразрывный дефис, как было', () => {
    expect(ORG_PHONE_CARNIVAL.label).toBe('(83347) 2‑22‑28')
    expect(ORG_PHONE_TRADE.label).toBe('(83347) 2‑28‑83')
    expect(ORG_PHONE_CARNIVAL.tel).toBe('+78334722228')
    expect(ORG_PHONE_TRADE.tel).toBe('+78334722883')
  })

  it('в текстовых файлах — обычный дефис, как было', () => {
    expect(phoneLabelAscii(ORG_PHONE_CARNIVAL.label)).toBe('(83347) 2-22-28')
    expect(phoneLabelAscii(ORG_PHONE_TRADE.label)).toBe('(83347) 2-28-83')
  })

  it('номер не написан руками больше нигде', () => {
    const consumers = [
      'src/app/(frontend)/layout.tsx',
      'src/lib/seo.ts',
      'src/app/llms.txt/route.ts',
      'src/lib/years.ts',
    ]
    const offenders = consumers.filter((file) => {
      const text = readFileSync(resolve(WEB_ROOT, file), 'utf8')
      return /83347|7833472/.test(text)
    })
    expect(offenders).toEqual([])
  })
})

// ── Источник официальной афиши: один адрес, а не четыре копии (промт #1081) ────
//
// ⚠️ ЧТО БЫЛО. Адрес поста, где опубликована официальная афиша праздника (РЦКД
// Малмыж, ВКонтакте), был написан руками в ЧЕТЫРЁХ местах: реестр фото
// (`lib/imageCredits.ts`), подпись под афишей на `/program` и дважды в
// летописи (`lib/years.ts` — подпись снимка и строка источников). Это тот же
// класс, что с телефонами (разбор #905): факт, написанный в нескольких
// копиях, разъезжается при первой же правке — и тогда «Источники фотографий»
// указывают на один пост, а подпись под афишей — на другой.
//
// Теперь адрес — одна константа, а сторож не даёт литералу вернуться в код.
// Видимый вывод — побайтно прежний.
describe('источник официальной афиши — один адрес', () => {
  it('адрес поста-источника не написан руками больше нигде', () => {
    const consumers = [
      'src/lib/imageCredits.ts',
      'src/app/(frontend)/program/page.tsx',
      'src/lib/years.ts',
      // Разметка: адрес там только в комментарии — и комментарий сторож не видит.
      'src/lib/seo.ts',
    ]
    const isComment = (line: string): boolean => /^\s*(\/\/|\/\*|\*|\{\/\*)/.test(line)
    const offenders = consumers.filter((file) => {
      const text = readFileSync(resolve(WEB_ROOT, file), 'utf8')
      return text
        .split(/\r?\n/)
        .filter((line) => !isComment(line))
        .some((line) => line.includes('217788511_5327'))
    })
    expect(offenders).toEqual([])
  })

  it('адрес — тот же пост, что был (значение зафиксировано)', () => {
    expect(FEST_AFISHA_SOURCE_URL).toBe('https://vk.com/wall-217788511_5327')
  })
})

// ── Подпись фотоархива оргкомитета: один текст, а не три копии (#1173) ────────
//
// ⚠️ ЧТО БЫЛО. Подпись источника снимков оргкомитета («Фотоархив оргкомитета
// Ярмарки Казанской») была написана руками в ТРЁХ местах: константа в
// `lib/galleryPhotos.ts` и дважды в `lib/years.ts` (подписи снимков 2024 года).
// Тот же класс, что с телефонами (#905) и адресом афиши (#1081): факт,
// написанный в нескольких копиях, разъезжается при первой же правке.
//
// Теперь подпись — одна константа (`lib/site.ts` → `GALLERY_ATTRIBUTION`),
// и сторож ищет её копии по всему `src/`.
//
// ⚠️ ЧТО НАМЕРЕННО ОСТАЛОСЬ СВОИМ ТЕКСТОМ. Подпись на странице «История»
// («Карнавальное шествие в историческом центре · фотоархив оргкомитета
// Ярмарки Казанской») — часть предложения, написанная строчными; замена её на
// константу с большой буквы изменила бы видимый вывод. Видимый вывод не
// трогаем — это правило проекта, а не забывчивость.
describe('подпись фотоархива оргкомитета — один источник', () => {
  it('подпись не написана руками больше нигде', () => {
    const SRC_ROOT = resolve(WEB_ROOT, 'src')
    const allowed = resolve(SRC_ROOT, 'lib/site.ts')
    const isComment = (line: string): boolean => /^\s*(\/\/|\/\*|\*|\{\/\*)/.test(line)
    const offenders = sourceFiles(SRC_ROOT)
      .filter((file) => file !== allowed)
      .filter((file) =>
        readFileSync(file, 'utf8')
          .split(/\r?\n/)
          .filter((line) => !isComment(line))
          .some((line) => line.includes(GALLERY_ATTRIBUTION)),
      )
      .map((file) => relative(SRC_ROOT, file).split('\\').join('/'))
    expect(offenders).toEqual([])
  })

  it('подпись — та же строка, что была (значение зафиксировано)', () => {
    expect(GALLERY_ATTRIBUTION).toBe('Фотоархив оргкомитета Ярмарки Казанской')
  })
})

// ── Тема карнаваля: один источник, а не четыре копии (разбор #920) ──────────
//
// ⚠️ ЧТО БЫЛО: тема года («Мы Вятские — люди хватские!») была написана в
// ЧЕТЫРЁХ местах: `lib/site.ts` (`FEST_THEME`), запасной текст программы на
// `/program`, описание страницы `/years` и запись 2026 года в летописи
// (`lib/years.ts`).
//
// Расхождение было бы МОЛЧАЛИВЫМ — ровно как с датой и годом (разборы #538,
// #832). При возврате праздника владелец правит тему в `FEST_THEME` и в
// летописи (так написано в `AGENTS.md` §Режим сайта), а текст программы и
// описание `/years` остались бы со старой темой: на сайте жили бы две разные
// темы года.
//
// Теперь `FEST_THEME` — источник для текстов сайта, летопись — источник для
// страницы летописи, а сторож проверяет, что тема ТЕКУЩЕГО года в летописи и
// в `FEST_THEME` — одна и та же. То есть при возврате праздника нельзя забыть
// ни одну из двух правок: забытая тихо разъезжалась бы.

/** Файлы, где тема года обязана приходить из `lib/site.ts` или из летописи. */
const THEME_SOURCES = [
  'src/app/(frontend)/page.tsx',
  'src/app/(frontend)/layout.tsx',
  'src/app/(frontend)/map/page.tsx',
  'src/app/(frontend)/program/page.tsx',
  'src/app/(frontend)/years/page.tsx',
  'src/app/llms.txt/route.ts',
  'src/lib/seo.ts',
  'src/lib/years.ts',
  'src/lib/site.ts',
]

/**
 * Где тема живёт своим текстом: константа (`lib/site.ts`) и летопись
 * (`lib/years.ts`). Летопись — историческая запись: при смене темы следующего
 * года прошлый год обязан остаться своим.
 */
const THEME_ALLOWED = new Set(['src/lib/site.ts', 'src/lib/years.ts'])

describe('тема карнаваля — один источник (разбор #920)', () => {
  const bareTheme = FEST_THEME.replace(/[«»]/g, '')

  it('тема текущего года в летописи совпадает с FEST_THEME', () => {
    const entry = YEARS.find((y) => y.year === Number(FEST_DATE_YEAR))
    expect(entry).toBeDefined()
    expect(entry?.theme).toBe(bareTheme)
  })

  // Побайтная сохранность видимого вывода: сведение к одному месту не должно
  // ни на байт сдвинуть текст, который человек видит.
  it('FEST_THEME — та же строка в ёлочках, что была в текстах', () => {
    expect(FEST_THEME).toBe('«Мы Вятские — люди хватские!»')
  })

  it('описание /years — побайтно прежнее', () => {
    expect(yearsIndexDescription()).toBe(
      'Летопись Ярмарки Казанской: ежегодные темы карнавального шествия с фотографиями и подробностями — от «Города мастеров» 2012 года до «Мы Вятские — люди хватские!» 2026 года.',
    )
  })

  it.each(THEME_SOURCES.filter((file) => !THEME_ALLOWED.has(file)))(
    'в %s нет копии темы года',
    (file) => {
      const text = readFileSync(resolve(WEB_ROOT, file), 'utf8')
      const isComment = (line: string): boolean => /^\s*(\/\/|\/\*|\*|\{\/\*)/.test(line)
      const unexpected = text
        .split(/\r?\n/)
        .filter((line) => !isComment(line))
        .filter((line) => line.includes(bareTheme))
      expect(unexpected).toEqual([])
    },
  )
})

describe('сессионная cookie админки: префикс __Host- (#285)', () => {  it('префикс начинается с __Host-', () => {
    expect(SESSION_COOKIE_PREFIX.startsWith('__Host-')).toBe(true)
  })

  // Проверяем не намерение, а результат: гоняем настоящий генератор Payload с
  // нашими настройками и смотрим на готовую строку Set-Cookie. Тест краснеет,
  // если кто-то уберёт secure или добавит domain — то есть на обеих формах
  // молчаливой поломки входа из G339.
  it('готовая cookie удовлетворяет всем четырём условиям __Host-', () => {
    const cookie = generatePayloadCookie({
      collectionAuthConfig: Users.auth as never,
      cookiePrefix: SESSION_COOKIE_PREFIX,
      token: 'TEST',
    })

    expect(cookie).toContain('__Host-payload-token=')
    expect(cookie).toMatch(/Path=\/(;|$)/)
    expect(cookie).toContain('Secure')
    // Domain у __Host--cookie запрещён: браузер отвергнет её молча.
    expect(cookie).not.toMatch(/Domain=/i)
  })

  it('в коллекции Users задан secure и не задан domain', () => {
    const cookies = (Users.auth as { cookies?: Record<string, unknown> }).cookies
    expect(cookies?.secure).toBe(true)
    expect(cookies && 'domain' in cookies).toBe(false)
  })
})

describe('письмо восстановления пароля', () => {
  const fp = (Users.auth as {
    forgotPassword?: {
      generateEmailSubject?: () => string
      generateEmailHTML?: (a?: { token?: string }) => string
    }
  }).forgotPassword

  it('тема и текст по-русски', () => {
    expect(fp?.generateEmailSubject?.()).toContain('Восстановление пароля')
    expect(fp?.generateEmailHTML?.({ token: 'T' })).toContain('Задать новый пароль')
  })

  // Ссылка обязана быть абсолютной: относительная в письме некликабельна, а
  // заметить это можно только получив письмо — то есть уже в проде.
  it('ссылка абсолютная, ведёт на /admin/reset/<токен> и содержит сам токен', () => {
    const html = fp?.generateEmailHTML?.({ token: 'ABC123' }) ?? ''
    const href = html.match(/href="([^"]+)"/)?.[1] ?? ''
    expect(href).toMatch(/^https?:\/\//)
    expect(href).toBe(`${SITE_URL}/admin/reset/ABC123`)
  })

  it('без токена не подставляет undefined в адрес', () => {
    const html = fp?.generateEmailHTML?.({}) ?? ''
    expect(html).not.toContain('undefined')
  })
})
