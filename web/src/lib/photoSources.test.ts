import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import {
  VK_PUBLICATIONS,
  VK_SOURCE_FIRST_MALMYZH,
  VK_SOURCE_RCKD,
  VK_SOURCE_SABANTUY,
} from './photoSources'
import { FEST_AFISHA_SOURCE_URL } from './site'
import {
  codeOnly,
  importsModule,
  relPath,
  reexportsRule,
  ruleOffenders,
  sourceFiles,
  stringLiterals,
  withoutComments,
  writesValue,
} from './testSupport'
import { YEARS } from './years'

// Источники фотографий летописи — один владелец (промт КАРМАНА #1459).
//
// ⚠️ ЧТО БЫЛО. Летопись (`lib/years.ts`) называла источник снимков РУКАМИ, и
// копий было 43:
//
//   • подпись паблика — «РЦКД Малмыж, ВКонтакте» (5), «Первый Малмыжский»,
//     ВКонтакте (12), «Сабантуй — Казанская», ВКонтакте (2) — 19 копий трёх
//     строк;
//   • адрес публикации — девять постов ВК, от 2 до 3 копий каждый — 24 копии
//     девяти адресов.
//
// Разъезд был МОЛЧАЛИВЫМ: правка одной копии не ломает ни сборку, ни тесты.
// А ломается ровно то, что читает человек:
//
//   • `lib/galleryPhotos.ts` → `uniqueCredits` схлопывает источники **по
//     ССЫЛКЕ** (подпись у постов одного паблика одна, а публикации разные).
//     Значит два разных адреса одной публикации дают ДВЕ строки источника —
//     ровно тот дефект, который этот хелпер когда-то чинил;
//   • на `/years/<год>` подпись снимка и строка «Источники» года — два показа
//     одного поста. Правка одной строки оставляет вторую старой.
//
// ⚠️ ПОЧЕМУ СТОРОЖ ОБХОДИТ ВЕСЬ ПРОЕКТ. Рукописный список файлов проверяет
// ровно те места, где копий и не было: копия в любом другом файле проходит
// молча (линза §3, стык 34). Обход — общий (`lib/testSupport.ts` →
// `ruleOffenders`), и признак копии — **содержимое литерала** (любой вид
// кавычек), а не подстрока в тексте.
//
// ⚠️ ЧТО СРАВНИВАЕТСЯ. Подпись и адрес — РАЗНЫЕ контракты: подпись называет
// паблик, адрес — публикацию внутри него. Одна подпись на много публикаций
// (у «Первого Малмыжского» шесть постов), и обратного нет. Поэтому список
// адресов — по публикациям, а подписей — три.

const WEB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

/** Корень исходников — от него считаются пути в отчётах сторожей. */
const SRC_ROOT = resolve(WEB_ROOT, 'src')

/** Владелец правила — ему можно писать факты руками. */
const OWNER = resolve(SRC_ROOT, 'lib/photoSources.ts')

/** Владелец адреса афиши — у него свой факт и свой сторож (`lib/site.test.ts`). */
const AFISHA_OWNER = resolve(SRC_ROOT, 'lib/site.ts')

/** Три подписи пабликов — факты, которые не пишутся руками вне владельца. */
const LABELS = [VK_SOURCE_RCKD, VK_SOURCE_FIRST_MALMYZH, VK_SOURCE_SABANTUY]

/** Адреса публикаций — то же. */
const ADDRESSES = VK_PUBLICATIONS.map((publication) => publication.url)

/**
 * Адреса, которыми владеет ЭТОТ модуль.
 *
 * ⚠️ Адрес афиши исключён не по недосмотру: у него **другой владелец**
 * (`lib/site.ts` → `FEST_AFISHA_SOURCE_URL`), потому что им делится ещё и
 * реестр свободных фотографий, и у него свой сторож (`lib/site.test.ts`).
 * Здесь он в списке публикаций — ССЫЛКОЙ на константу, а не копией строки.
 */
const OWNED_ADDRESSES = ADDRESSES.filter((url) => url !== FEST_AFISHA_SOURCE_URL)

/**
 * Этот сторож — исключение из правила, и исключение НАЗВАНО (линза §3).
 *
 * ⚠️ Он держит «ожидаемые строки» контракта, чтобы закрепить его побайтно:
 * подписи пабликов и адреса публикаций написаны здесь литералами — иначе
 * правка владельца прошла бы мимо теста незамеченной. Копия контракта здесь
 * безопасна: правило «подпись не пишется руками» рядом и ловит всё остальное.
 */
const GUARD = resolve(SRC_ROOT, 'lib/photoSources.test.ts')

/**
 * Сторож `lib/site.ts` — у него свой факт и свой сторож.
 *
 * ⚠️ Он тоже закрепляет адрес афиши побайтно (`expect(FEST_AFISHA_SOURCE_URL)
 * .toBe('…')`), то есть держит копию контракта. Копия безопасна: правило
 * «адрес не пишется руками» у него рядом.
 */
const SITE_GUARD = resolve(SRC_ROOT, 'lib/site.test.ts')

/**
 * Сторож показа источника — `app/(frontend)/_components/SourceLink.test.ts`.
 *
 * ⚠️ Он держит «ожидаемые строки» контракта: подпись и адрес источника
 * написаны там литералами, потому что вывод страницы закрепляется побайтно.
 * Копия контракта здесь безопасна: рядом правило «подпись не пишется руками»
 * и проверка «пара совпадает с парой владельца».
 */
const SOURCE_GUARD = resolve(SRC_ROOT, 'app/(frontend)/_components/SourceLink.test.ts')

/**
 * Нарушения по всем значениям сразу — **за один обход**.
 *
 * ⚠️ ПОЧЕМУ ОДИН ОБХОД, А НЕ ПО ОДНОМУ НА ЗНАЧЕНИЕ (замер 07.12). Проверка
 * «каждое значение отдельно» означала бы 13 полных обходов дерева (3 подписи +
 * 9 адресов + адрес афиши): под нагрузкой полного прогона один тест уходил за
 * 5 с — и vitest отдавал **таймаут**, а не отчёт о нарушении. То есть сторож
 * выглядел бы «упавшим по другой причине», и это худший вид отчёта: не сказано,
 * что именно нарушено.
 *
 * Теперь файл читается и разбирается **один раз**, а проверяются все значения
 * — и в отчёте сразу видно, ЧТО и ГДЕ написано руками.
 *
 * ⚠️ ДВЕ ФОРМЫ КОПИИ (промт КАРМАНА #0, замер 10.12). Правило «подпись паблика
 * не пишется руками» знало ОДНУ форму — строковый литерал, — а факта было
 * больше, и обе копии проходили молча:
 *
 *   • `lib/galleryPhotos.test.ts` — копия литералом, но в ТЕСТЕ, а обход по
 *     умолчанию тесты не видит (`sourceFiles` без `includeTests`);
 *   • `app/(frontend)/program/page.tsx` — копия JSX-ТЕКСТОМ (то есть не
 *     литералом вовсе): даже с тестами `writesValue` её бы не поймал, потому
 *     что он сравнивает СОДЕРЖИМОЕ литерала, а JSX-текст литералом не
 *     является.
 *
 * Ровно тот класс, что закрывали для рукописных списков и для имён полей
 * (линза §3, стыки 32–35): «правило есть, а проверка знала одну форму».
 *
 * Теперь обе формы: литерал (`writesValue`) и голый текст кода (`codeOnly` —
 * комментарии и содержимое литералов сняты, остаётся настоящий код, в том
 * числе JSX-текст). И обход видит ТЕСТЫ.
 */
const offendersByValue = (values: string[], allowed: string[]): string[] => {
  const found: string[] = []
  for (const file of sourceFiles(SRC_ROOT, { includeTests: true })) {
    if (allowed.includes(file)) continue
    const text = readFileSync(file, 'utf8')
    const code = withoutComments(text)
    const only = codeOnly(text)
    for (const value of values) {
      if (writesValue(code, value) || only.includes(value)) {
        found.push(`${relPath(file, SRC_ROOT)}: ${value}`)
      }
    }
  }
  return found
}

describe('источники фотографий летописи — один владелец', () => {
  it('подпись паблика не написана руками вне владельца', () => {
    const offenders = offendersByValue(LABELS, [OWNER, GUARD, SOURCE_GUARD])
    expect(offenders, 'подпись паблика написана руками вне владельца').toEqual([])
  })

  it('адрес публикации не написан руками вне владельца', () => {
    const offenders = offendersByValue(OWNED_ADDRESSES, [OWNER, GUARD, SOURCE_GUARD])
    expect(offenders, 'адрес публикации написан руками вне владельца').toEqual([])
  })

  // ⚠️ АДРЕС АФИШИ — ДРУГОЙ ВЛАДЕЛЕЦ, и это сказано вслух. Он живёт в
  // `lib/site.ts` (`FEST_AFISHA_SOURCE_URL`), потому что им делится ещё и
  // реестр свободных фотографий (`lib/imageCredits.ts`), и у него свой
  // сторож (`lib/site.test.ts`). Здесь он в списке публикаций — ССЫЛКОЙ на
  // константу, а не копией строки: поэтому литерал адреса не должен появляться
  // ни в новом владельце, ни где-либо ещё.
  it('адрес афиши написан ровно в одном месте — у владельца в lib/site.ts', () => {
    const offenders = offendersByValue([FEST_AFISHA_SOURCE_URL], [AFISHA_OWNER, GUARD, SITE_GUARD])
    expect(offenders, 'адрес афиши скопирован в другое место').toEqual([])
  })

  // ⚠️ ПРАВИЛО «ИСТОЧНИК ВЗЯТ У ВЛАДЕЛЬЦА» — ПО ФАКТУ, А НЕ ПО НАПИСАНИЮ.
  // Проверяем не «в файле есть константа», а «у снимка подпись и адрес — та
  // пара, которую объявил владелец»: иначе копия, написанная руками, прошла
  // бы сторож молча.
  it('источник каждого снимка летописи взят у владельца', () => {
    const offenders: string[] = []
    for (const year of YEARS) {
      for (const photo of year.photos) {
        if (photo.credit.url === null) continue
        const known = VK_PUBLICATIONS.some(
          (publication) => publication.url === photo.credit.url && publication.label === photo.credit.label,
        )
        if (!known) {
          offenders.push(`${year.year}/${photo.src}: ${photo.credit.label} → ${photo.credit.url}`)
        }
      }
    }
    expect(offenders).toEqual([])
  })

  it('источники года с адресом поста взяты у владельца', () => {
    const owners = new Set(ADDRESSES)
    const offenders: string[] = []
    for (const year of YEARS) {
      for (const source of year.sources) {
        if (!source.url.startsWith('https://vk.com/wall-')) continue
        if (!owners.has(source.url)) offenders.push(`${year.year}: ${source.label} → ${source.url}`)
      }
    }
    expect(offenders).toEqual([])
  })

  // ⚠️ ПАБЛИК ОДИН НА ПУБЛИКАЦИЮ ГОДА. В текущих данных у каждого года с
  // фотографиями из ВК ровно одна публикация-источник: два разных адреса в
  // одном году означали бы, что подписи разъехались (и что `uniqueCredits`
  // показал бы два источника одного года).
  it('в одном году у всех снимков из ВК один источник', () => {
    const offenders: string[] = []
    for (const year of YEARS) {
      const used = new Set(
        year.photos.filter((photo) => photo.credit.url !== null).map((photo) => `${photo.credit.label} → ${photo.credit.url}`),
      )
      if (used.size > 1) offenders.push(`${year.year}: ${[...used].join(' | ')}`)
    }
    expect(offenders).toEqual([])
  })

  it('у каждой публикации подпись из списка подписей владельца', () => {
    for (const publication of VK_PUBLICATIONS) {
      expect(LABELS).toContain(publication.label)
    }
  })

  // ⚠️ ВТОРОГО ПУТИ ИМПОРТА НЕТ. Иначе правило можно было бы обойти, не
  // заметив: потребитель взял бы подпись из другого модуля, и правка одного
  // места оставила бы другие старыми (линза §3, стык 35).
  it('правило не переэкспортируется из другого модуля', () => {
    const owner = {
      names: ['VK_SOURCE_RCKD', 'VK_SOURCE_FIRST_MALMYZH', 'VK_SOURCE_SABANTUY', 'VK_PUBLICATIONS'],
      module: 'photoSources',
    }
    const offenders = ruleOffenders(SRC_ROOT, (code) => reexportsRule(code, owner), {
      allowed: [OWNER],
    })
    expect(offenders).toEqual([])
  })
})

// ⚠️ ВИДИМЫЙ ВЫВОД — ПОБАЙТНО ПРЕЖНИЙ. Подписи и адреса закреплены: смена
// любого из них меняет то, что человек читает на странице года, на галерее и
// на странице «Источники фотографий».
describe('значения источников закреплены', () => {
  it('подписи пабликов — те же строки', () => {
    expect(VK_SOURCE_RCKD).toBe('РЦКД Малмыж, ВКонтакте')
    expect(VK_SOURCE_FIRST_MALMYZH).toBe('«Первый Малмыжский», ВКонтакте')
    expect(VK_SOURCE_SABANTUY).toBe('«Сабантуй — Казанская», ВКонтакте')
  })

  it('адреса публикаций — те же посты', () => {
    expect(ADDRESSES).toEqual([
      'https://vk.com/wall-217788511_5327',
      'https://vk.com/wall-217788511_4081',
      'https://vk.com/wall-217788511_745',
      'https://vk.com/wall-213609985_165',
      'https://vk.com/wall-86517261_110010',
      'https://vk.com/wall-86517261_108514',
      'https://vk.com/wall-86517261_117054',
      'https://vk.com/wall-86517261_117118',
      'https://vk.com/wall-86517261_109167',
      'https://vk.com/wall-86517261_123399',
    ])
  })
})

// ── Форма источника и его показ — по одному месту ────────────────────────────
//
// ⚠️ ЗАЧЕМ (промт КАРМАНА #0, замер 10.12). Форма «источник фотографии»
// (подпись + адрес) была объявлена в ЧЕТЫРЁХ модулях, а правило «показать
// источник: есть адрес — ссылка, нет — подпись текстом» было написано руками в
// ЧЕТЫРЁХ местах. Оба правила — контракты, а контракт, написанный много раз,
// разъезжается при первой же правке.
describe('форма источника и его показ — по одному месту', () => {
  /**
   * Владелец ФОРМЫ источника.
   *
   * ⚠️ Форма — не картинка и не текст, а контракт между реестром и потребителями:
   * подпись (паблик) и адрес (публикация). Если она объявлена в нескольких
   * модулях, то одна копия может состареть, и расхождение видно только в
   * типах — то есть не сразу и не на живой странице.
   */
  const FORM_OWNER = OWNER

  it('форма источника объявлена ровно в одном месте', () => {
    const offenders = ruleOffenders(
      SRC_ROOT,
      (code) =>
        reexportsRule(code, { names: ['PhotoCredit', 'PhotoSourceLink'], module: 'photoSources' }),
      { allowed: [FORM_OWNER] },
    )
    expect(offenders, 'форма источника объявлена в другом месте').toEqual([])
  })

  /**
   * Показ источника — общий компонент.
   *
   * ⚠️ Компонент — `app/(frontend)/_components/SourceLink.tsx`. Раньше правило
   * «есть адрес — ссылка, нет — подпись» было написано руками в четырёх
   * местах, и копии разошлись: три разных `rel` и стрелочка «↗» на одной
   * странице.
   */
  const RENDER_OWNER = resolve(SRC_ROOT, 'app/(frontend)/_components/SourceLink.tsx')

  it('источник показывается общим компонентом', () => {
    const offenders = ruleOffenders(
      resolve(SRC_ROOT, 'app/(frontend)'),
      (code) => /\bcredit\.(url|label)\b/.test(code) && !importsModule(code, 'SourceLink'),
      { allowed: [RENDER_OWNER] },
    )
    expect(offenders, 'источник показан руками, а не общим компонентом').toEqual([])
  })
})

// ── ФАКТ: подпись и адрес — та пара, что у владельца ────────────────────────
//
// ⚠️ ПОЧЕМУ ОТДЕЛЬНАЯ ПРОВЕРКА (промт КАРМАНА #0, замер 10.12). Проверка
// «подпись паблика не написана руками» сравнивает СОДЕРЖИМОЕ литерала с
// подписью владельца. Но копия подписи в `lib/galleryPhotos.test.ts` успела
// РАЗОЙТИСЬ с владельцем: в ёлочках — ««Первый Малмыжский», ВКонтакте», а в
// копии — «Первый Малмыжский, ВКонтакте». То есть копия перестала быть копией
// — и проверка по значению её уже не видела: строки разные.
//
// Проверка по ФАКТУ ловит именно это: подпись, написанная руками, — та же
// строка, что у владельца. Сравнение идёт по СУТИ подписи (без кавычек-ёлочек
// и без регистра): разошлась копия — значит, подпись называет не тот паблик.
describe('подпись источника — та же строка, что у владельца', () => {
  /**
   * Подпись по сути: без «ёлочек», без лишних пробелов, без регистра.
   *
   * ⚠️ Зачем «по сути», а не побайтно. Копия подписи РАЗОШЛАСЬ с владельцем
   * именно по кавычкам: ««Первый Малмыжский», ВКонтакте» против «Первый
   * Малмыжский, ВКонтакте». Побайтное сравнение такую копию не увидит (строки
   * разные, и поиск по значению её тоже не видел). А по сути это ОДНА и та же
   * подпись — и подпись источника, то есть атрибуция.
   */
  const labelByEssence = (label: string): string =>
    label
      .replace(/[«»„“”"'`]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase()

  it('подпись, написанная руками, совпадает с подписью владельца', () => {
    const owners = new Map(LABELS.map((label) => [labelByEssence(label), label]))
    const offenders: string[] = []
    for (const file of sourceFiles(SRC_ROOT, { includeTests: true })) {
      if ([OWNER, GUARD, SITE_GUARD].includes(file)) continue
      const code = withoutComments(readFileSync(file, 'utf8'))
      for (const literal of stringLiterals(code)) {
        const owner = owners.get(labelByEssence(literal))
        if (owner === undefined) continue
        if (literal !== owner) {
          offenders.push(`${relPath(file, SRC_ROOT)}: «${literal}» вместо «${owner}»`)
        }
      }
    }
    expect(offenders, 'подпись источника разошлась с подписью владельца').toEqual([])
  })
})

describe('пара «подпись + адрес» — та же, что у владельца', () => {
  /** Пары «подпись + адрес», написанные руками: `{ label: '…', url: '…' }`. */
  const handwrittenPairs = (code: string): { label: string; url: string }[] => {
    const pairs: { label: string; url: string }[] = []
    const labelFirst = /label\s*:\s*(['"`])([^'"`]*)\1\s*,\s*url\s*:\s*(['"`])([^'"`]*)\3/g
    for (const match of code.matchAll(labelFirst)) {
      pairs.push({ label: match[2] as string, url: match[4] as string })
    }
    const urlFirst = /url\s*:\s*(['"`])([^'"`]*)\1\s*,\s*label\s*:\s*(['"`])([^'"`]*)\3/g
    for (const match of code.matchAll(urlFirst)) {
      pairs.push({ label: match[4] as string, url: match[2] as string })
    }
    return pairs
  }

  it('пара, написанная руками, совпадает с парой владельца', () => {
    const byUrl = new Map(VK_PUBLICATIONS.map((publication) => [publication.url, publication.label]))
    const offenders: string[] = []
    for (const file of sourceFiles(SRC_ROOT, { includeTests: true })) {
      const code = withoutComments(readFileSync(file, 'utf8'))
      for (const pair of handwrittenPairs(code)) {
        const expected = byUrl.get(pair.url)
        if (expected === undefined) continue
        if (pair.label !== expected) {
          offenders.push(`${relPath(file, SRC_ROOT)}: «${pair.label}» → ${pair.url}`)
        }
      }
    }
    expect(offenders, 'пара «подпись + адрес» не совпадает с парой владельца').toEqual([])
  })

  // ⚠️ ГРАНИЦА НАЗВЕНА ЧЕСТНО. Проверка ловит пары, у которых ОБЕ части
  // написаны литералами. Пара, где подпись взята ссылкой на константу, а адрес
  // написан строкой, — это уже не «пара, написанная руками»: подпись у неё
  // у владельца по построению. А вот ПЕРЕПУТАННАЯ пара (подпись одного
  // паблика с адресом другого) под эту проверку не попадает — зато её ловит
  // проверка данных: «источник каждого снимка летописи взят у владельца».
})
