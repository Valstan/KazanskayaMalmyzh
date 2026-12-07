import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import {
  callersOf,
  callsHelper,
  codeOf,
  declaresFieldByHand,
  fieldDeclarationOffenders,
  importsModule,
  mentionsCollection,
  reexportsRule,
  relPath,
  ruleOffenders,
  sourceFiles,
  withoutComments,
  writesFieldName,
  writesValue,
} from './testSupport'

import { visitorFactKeyField, visitorFactValueField } from '../fields/visitorFacts'

// Правила чтения проекта — ОДНО место (`lib/testSupport.ts`).
//
// ⚠️ ПОЧЕМУ У ЭТОГО МОДУЛЯ СВОЙ ТЕСТ (промт КАРМАНА #1292). Сторож, который
// проверяет правило, должен быть проверен сам: иначе дыра в нём живёт тихо.
// Раньше правило «прочитать исходник без комментариев» было написано руками в
// семи местах, и дыра в нём (обрезка строки по `//` внутри строкового
// литерала) прошла мимо ВСЕХ сторожей: отчёт был зелёный при красном факте.
//
// Здесь — таблица примеров: что считается нарушением, а что нет (линза §3,
// стык 28: «у каждого сторожа есть таблица примеров»).

const SRC_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

describe('исходник без комментариев', () => {
  it('комментарий до конца строки снимается', () => {
    const code = withoutComments('const a = 1 // пояснение')
    expect(code.trimEnd()).toBe('const a = 1')
    expect(code).not.toContain('пояснение')
  })

  it('блочный комментарий снимается целиком', () => {
    const code = withoutComments('/* пояснение\nвторая строка */const a = 1')
    expect(code).not.toContain('пояснение')
    expect(code).not.toContain('вторая строка')
    expect(code.trimEnd().endsWith('const a = 1')).toBe(true)
  })

  it('номера строк сохраняются: комментарий не съедает строку', () => {
    const code = withoutComments('/* a\nb\nc */\nconst a = 1')
    expect(code.split('\n')).toHaveLength(4)
  })

  // ⚠️ ГЛАВНАЯ ДЫРА, БЫВШАЯ В МОДУЛЕ (замер 05.12). Прежняя реализация резала
  // строку по первому `//` — даже если он стоял ВНУТРИ строкового литерала. То
  // есть всё, что стояло на той же строке дальше, становилось невидимым для
  // сторожа, и копия имени поля проходила молча.
  it('«//» внутри строкового литерала — не комментарий: строка не режется', () => {
    const code = "const data = { source: 'https://vk.com/wall-1_2', tokenHash: 'abc' }"
    expect(withoutComments(code)).toBe(code)
    expect(withoutComments(code)).toContain('tokenHash')
  })

  it('«//» внутри шаблонной строки — тоже не комментарий', () => {
    const code = 'const url = `https://${host}/news`'
    expect(withoutComments(code)).toBe(code)
  })

  it('кавычка в регулярном выражении не путает разбор', () => {
    const code = "const re = /['\"]/; const after = 'tokenHash'"
    expect(withoutComments(code)).toBe(code)
  })

  it('комментарий после кода снимается, а код перед ним — остаётся', () => {
    const code = withoutComments('const tokenHash = 1 // имя поля пишем руками')
    expect(code).toContain('const tokenHash = 1')
    expect(code).not.toContain('пишем руками')
  })

  it('строка не режется по «//» и на строке с экранированной кавычкой', () => {
    const code = "const s = 'it\\'s // not a comment'"
    expect(withoutComments(code)).toBe(code)
  })
})

describe('значение, написанное руками', () => {
  it.each([
    ["'published'", true],
    ['"published"', true],
    ['`published`', true],
    ["'Published'", false],
    ["'publishedly'", false],
    ['published', false],
  ])('написание %s → нарушение: %s', (snippet, expected) => {
    expect(writesValue(snippet, 'published')).toBe(expected)
  })

  it('в комментарии значения нет — сторож смотрит код', () => {
    expect(writesValue("// раньше было 'published'\nconst a = 1", 'published')).toBe(false)
  })

  // ⚠️ Упоминание значения ВНУТРИ чужой строки — не копия контракта: описание
  // поля вправе цитировать значение («Источник — `self` (сам)…»). Сравнивать
  // надо само значение, а не любое его упоминание.
  it('упоминание значения внутри чужой строки — не нарушение', () => {
    // Описание поля в админке — строковый литерал, внутри которого значение
    // процитировано (обратные кавычки — часть текста описания).
    const description = "description: 'Источник — `self` (сам), `doc:<ref>`'"
    expect(writesValue(description, 'self')).toBe(false)
    expect(writesValue("'self'", 'self')).toBe(true)
  })
})

describe('имя поля, написанное руками', () => {
  it.each([
    ["{ tokenHash: 'abc' }", true],
    ['{ url: "https://x", tokenHash: "abc" }', true],
    ['{ tokenHash }', true],
    ["'tokenHash'", true],
    ['tokenHash?: string | null', false],
  ])('написание %s → нарушение: %s', (snippet, expected) => {
    expect(writesFieldName(snippet, 'tokenHash')).toBe(expected)
  })

  it('копия поля после адреса на той же строке — видна (была дыра)', () => {
    const code = "const data = { source: 'https://vk.com/wall-1_2', tokenHash: 'abc' }"
    expect(writesFieldName(code, 'tokenHash')).toBe(true)
  })

  // ⚠️ ДЫРА, БЫВШАЯ В ПРАВИЛЕ (промт КАРМАНА #1334, замер 05.12). Проверка
  // «имя поля строкой» знала только `'…'` и `"…"`, — и обратные кавычки
  // пропускала: копия имени поля в `` { `tokenHash`: … } `` проходила сторож
  // МОЛЧА, то есть отчёт был зелёный при красном факте. Соседнее правило
  // «значение написано руками» обратные кавычки ловило — правило было одно,
  // а знал его не весь сторож.
  it('обратные кавычки — тоже копия имени поля', () => {
    expect(writesFieldName('{ `tokenHash`: "abc" }', 'tokenHash')).toBe(true)
    expect(writesFieldName('`tokenHash`', 'tokenHash')).toBe(true)
    expect(writesFieldName('{ url: "https://x", `tokenHash`: "abc" }', 'tokenHash')).toBe(true)
  })

  // Сравнивается СОДЕРЖИМОЕ литерала, а не любое упоминание: описание поля
  // вправе цитировать имя (линза §3 — «сторож смотрит факт, а не написание»).
  it('упоминание имени внутри чужой строки — не копия', () => {
    expect(writesFieldName("description: 'Поле `tokenHash` хранит хэш'", 'tokenHash')).toBe(false)
    expect(writesFieldName("// tokenHash\nconst a = 1", 'tokenHash')).toBe(false)
  })
})

describe('коллекция, упомянутая в коде', () => {
  it.each([
    ["'visitor-facts'", true],
    ['"visitor-facts"', true],
    ['`visitor-facts`', true],
    ['visitor-facts', false],
    ["'visitor-facts-extra'", false],
    ["// 'visitor-facts'", false],
  ])('написание %s → упоминание: %s', (snippet, expected) => {
    expect(mentionsCollection(snippet, 'visitor-facts')).toBe(expected)
  })

  // ⚠️ ДЫРА, БЫВШАЯ В ЧЕТЫРЁХ КОПИЯХ ПРАВИЛА (промт КАРМАНА #1334, замер
  // 05.12). Множество «файлов, которые работают с коллекцией» считалось
  // своей копией проверки, и копия знала ТОЛЬКО одинарные кавычки: файл,
  // назвавший коллекцию в двойных, выпадал из узкого правила целиком — и имя
  // поля, написанное руками в нём, проходило молча.
  it('название коллекции в двойных кавычках — тоже упоминание', () => {
    expect(mentionsCollection('payload.find({ collection: "visitor-facts" })', 'visitor-facts')).toBe(true)
    expect(mentionsCollection('payload.find({ collection: `visitor-facts` })', 'visitor-facts')).toBe(true)
  })
})

describe('объявление поля в коллекции', () => {
  // ⚠️ ДЫРА, БЫВШАЯ В ШЕСТИ КОПИЯХ ПРАВИЛА (промт КАРМАНА #1357, замер
  // 05.12). Проверка «в коллекции поле не объявляется руками» была написана
  // шестью копиями, и каждая знала ТОЛЬКО одну форму: `name: 'поле'` в
  // одинарных кавычках. Объявление в двойных или обратных кавычках проходило
  // сторож МОЛЧА — то есть отчёт был зелёный при красном факте.
  it.each([
    ["const f = { name: 'factKey' }", true],
    ['const f = { name: "factKey" }', true],
    ['const f = { name: `factKey` }', true],
    ['const f = { name: FACT_KEY_FIELD }', false],
    ["// раньше было name: 'factKey'", false],
    ["description: 'Поле `factKey` хранит вопрос'", false],
  ])('объявление %s → объявлено руками: %s', (snippet, expected) => {
    expect(declaresFieldByHand(snippet, 'factKey')).toBe(expected)
  })

  // ⚠️ И ВТОРАЯ ДЫРА ТОЙ ЖЕ КОПИИ: хелпер считался взятым, если его имя
  // встречалось в исходнике — ВКЛЮЧАЯ комментарий. То есть объявление поля
  // можно было убрать из коллекции, оставив упоминание в комментарии, — и
  // сторож оставался зелёным.
  it('хелпер, упомянутый в комментарии, не считается взятым', () => {
    expect(callsHelper("// visitorFactKeyField() — было здесь\nconst a = 1", visitorFactKeyField)).toBe(false)
    expect(callsHelper('visitorFactKeyField()', visitorFactKeyField)).toBe(true)
  })

  // Имя — ОТДЕЛЬНЫМ словом: `legacyVisitorFactKeyField(` — другой хелпер, и
  // подстрока не должна считаться вызовом нашего.
  it('чужое имя с тем же хвостом — не вызов нашего хелпера', () => {
    expect(callsHelper('legacyVisitorFactKeyField()', visitorFactKeyField)).toBe(false)
  })

  // Пробел перед скобкой — тоже вызов: `includes('visitorFactKeyField(')`
  // его пропускал, то есть копия правила знала одну форму вызова.
  it('пробел перед скобкой — вызов', () => {
    expect(callsHelper('visitorFactKeyField ()', visitorFactKeyField)).toBe(true)
  })

  // Сторож целиком: нарушения перечисляются, а порядок прежний.
  it('сторож объявления: нарушения названы, чистая коллекция — пусто', () => {
    const clean = "visitorFactKeyField()\nvisitorFactValueField()"
    expect(
      fieldDeclarationOffenders(clean, ['factKey', 'value'], [
        visitorFactKeyField,
        visitorFactValueField,
      ]),
    ).toEqual([])

    const dirty = 'visitorFactKeyField()\nconst f = { name: "value", type: "text" }'
    expect(
      fieldDeclarationOffenders(dirty, ['factKey', 'value'], [
        visitorFactKeyField,
        visitorFactValueField,
      ]),
    ).toEqual(['value: поле объявлено руками', 'visitorFactValueField: общий хелпер не взят'])
  })
})

describe('обход проекта', () => {
  it('исходники — без тестов', () => {
    const files = sourceFiles(SRC_ROOT)
    expect(files.length).toBeGreaterThan(0)
    expect(files.some((file) => /\.test\.tsx?$/.test(file))).toBe(false)
  })

  // ⚠️ ФЛАГ `includeTests` (промт КАРМАНА #1479). Обход по умолчанию тесты не
  // видит — и это правильно для большинства сторожей («поле не объявляется
  // руками» касается рантайма). Но есть контракты, у которых копия живёт
  // именно в тесте: имя секрета клиента ЕСА было написано руками в двух
  // тестах, то есть тесты проверяли не то, что в бою.
  //
  // Свой обход для этого писать нельзя («как обходить проект» — правило одно
  // место, и копия обхода разъехалась бы при первой же правке), поэтому обход
  // остаётся один, а сторож, которому нужны и тесты, включает их флагом.
  it('с флагом обход видит и тесты — и ничего не теряет', () => {
    const withoutTests = sourceFiles(SRC_ROOT)
    const withTests = sourceFiles(SRC_ROOT, { includeTests: true })
    expect(withTests.some((file) => /\.test\.tsx?$/.test(file))).toBe(true)
    // Всё, что было видно раньше, — видно и теперь: флаг только ДОБАВЛЯЕТ.
    expect(withoutTests.every((file) => withTests.includes(file))).toBe(true)
  })

  it('сторож с флагом ловит копию контракта и в тесте', () => {
    // Признак, который живёт ТОЛЬКО в тестах: вызов `describe(`. По умолчанию
    // обход тесты не видит — и копия правила, написанная в тесте, прошла бы
    // молча; с флагом — названа.
    const detect = (code: string) => code.includes('describe(')
    expect(ruleOffenders(SRC_ROOT, detect)).toEqual([])
    const withTests = ruleOffenders(SRC_ROOT, detect, { includeTests: true })
    expect(withTests.length).toBeGreaterThan(0)
    // Названы именно тесты — то есть обход не подхватил лишнего.
    expect(withTests.every((file) => file.endsWith('.test.ts'))).toBe(true)
  })
  it('путь в отчёте — со слешами на любой системе', () => {
    expect(relPath(`${SRC_ROOT}/a/b.ts`, SRC_ROOT)).toBe('a/b.ts')
  })

  it('вызовы находятся по коду, а не по упоминанию в комментарии', () => {
    // `eventInterval` — общий модуль; его зовут ровно три места.
    expect(callersOf(SRC_ROOT, 'eventInterval', [resolve(SRC_ROOT, 'lib/datetime.ts')]).sort()).toEqual([
      'app/(frontend)/_components/ProgramLive.tsx',
      'lib/seo.ts',
      'lib/venues.ts',
    ])
  })

  it('нарушения собираются одним местом: обход, «кому можно» и путь', () => {
    const offenders = ruleOffenders(
      SRC_ROOT,
      (code) => code.includes('eventInterval('),
      { allowed: [resolve(SRC_ROOT, 'lib/datetime.ts')] },
    )
    expect(offenders.sort()).toEqual([
      'app/(frontend)/_components/ProgramLive.tsx',
      'lib/seo.ts',
      'lib/venues.ts',
    ])
  })

  it('код файла читается без комментариев', () => {
    const code = codeOf(resolve(SRC_ROOT, 'lib/datetime.ts'))
    expect(code).not.toContain('⚠️')
    expect(code).toContain('export const eventInterval')
  })
})

// ── Второй путь импорта (промт КАРМАНА #1385) ───────────────────────────────
//
// ⚠️ ДЫРА, БЫВШАЯ В ПРАВИЛЕ ПРОВЕРКИ. Проверка «правило не переэкспортируется
// из другого модуля» знала ДВЕ формы (`export const postPath = …` и
// `export { postPath }`), а звёздный переэкспорт `export * from './postAddress'`
// проходил сторож МОЛЧА. А это ровно тот второй путь импорта, ради которого
// сторож и написан.

const ADDRESS_OWNER = {
  names: ['postAddress', 'postPath', 'postHref', 'postIdFromAddress'],
  module: 'postAddress',
}

describe('второй путь импорта', () => {
  it.each([
    // Звёздный переэкспорт владельца — форма, которую сторож НЕ знал.
    ["export * from './postAddress'", true],
    ["export * as address from './postAddress'", true],
    ["export * from '../lib/postAddress'", true],
    ['export * from "@/lib/postAddress"', true],
    // Именованный переэкспорт.
    ["export { postPath }", true],
    ["export { postPath as address }", true],
    ["export { postPath } from './postAddress'", true],
    ["export { postAddress, postPath } from './postAddress'", true],
    ["export type { postPath } from './postAddress'", true],
    // Своя копия правила под тем же именем.
    ['export const postPath = () => "/news/1"', true],
    ['export function postPath() {}', true],
    // Чужое правило и чужая форма — не нарушение.
    ["export * from './postSomethingElse'", false],
    ["export { otherPath } from './postAddress'", false],
    ['export const otherPath = () => 1', false],
    // Комментарий — описание правила, а не его копия.
    ["// export * from './postAddress'", false],
    ["/* export { postPath } */", false],
  ])('переэкспорт %s → нарушение: %s', (snippet, expected) => {
    expect(reexportsRule(snippet, ADDRESS_OWNER)).toBe(expected)
  })

  it('правило читает код: переэкспорт в комментарии не считается', () => {
    expect(
      reexportsRule(
        "// раньше было так: export * from './postAddress'\nconst a = 1",
        ADDRESS_OWNER,
      ),
    ).toBe(false)
  })
})

describe('потребитель берёт правило из владельца', () => {
  it.each([
    ["import { postPath } from '../lib/postAddress'", true],
    ['import { postPath } from "../lib/postAddress"', true],
    ['import { postPath } from "@/lib/postAddress"', true],
    ["import postAddress from './postAddress'", true],
    ["import './postAddress'", true],
    ["const { postPath } = await import('./postAddress')", true],
    // Импорта нет — а правило про другое.
    ["import { postPath } from './postOther'", false],
    ['const url = "/news/postAddress"', false],
  ])('импорт %s → правило взято: %s', (snippet, expected) => {
    expect(importsModule(snippet, 'postAddress')).toBe(expected)
  })

  // ⚠️ ЛОЖНЫЙ ЗЕЛЁНЫЙ, КОТОРЫЙ БЫЛ. Прежняя проверка читала СЫРОЙ исходник,
  // и упоминание импорта в комментарии считалось импортом: файл без всякого
  // импорта проходил сторож как добросовестный потребитель.
  it('упоминание импорта в комментарии — не импорт', () => {
    expect(
      importsModule(
        "// раньше здесь было: import { postPath } from '../lib/postAddress'\nconst a = 1",
        'postAddress',
      ),
    ).toBe(false)
  })

  // ⚠️ И ЛОЖНЫЙ КРАСНЫЙ, КОТОРЫЙ БЫЛ. Прежняя проверка знала только одинарные
  // кавычки, и честный импорт в двойных считался ОТСУТСТВИЕМ импорта.
  it('импорт в двойных кавычках — тоже импорт', () => {
    expect(importsModule('import { postPath } from "../lib/postAddress"', 'postAddress')).toBe(true)
  })
})
