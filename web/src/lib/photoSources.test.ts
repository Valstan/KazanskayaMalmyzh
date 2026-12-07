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
import { codeOf, relPath, reexportsRule, ruleOffenders, sourceFiles, writesValue } from './testSupport'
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
 */
const offendersByValue = (values: string[], allowed: string[]): string[] => {
  const found: string[] = []
  for (const file of sourceFiles(SRC_ROOT)) {
    if (allowed.includes(file)) continue
    const code = codeOf(file)
    for (const value of values) {
      if (writesValue(code, value)) found.push(`${relPath(file, SRC_ROOT)}: ${value}`)
    }
  }
  return found
}

describe('источники фотографий летописи — один владелец', () => {
  it('подпись паблика не написана руками вне владельца', () => {
    const offenders = offendersByValue(LABELS, [OWNER])
    expect(offenders, 'подпись паблика написана руками вне владельца').toEqual([])
  })

  it('адрес публикации не написан руками вне владельца', () => {
    const offenders = offendersByValue(OWNED_ADDRESSES, [OWNER])
    expect(offenders, 'адрес публикации написан руками вне владельца').toEqual([])
  })

  // ⚠️ АДРЕС АФИШИ — ДРУГОЙ ВЛАДЕЛЕЦ, и это сказано вслух. Он живёт в
  // `lib/site.ts` (`FEST_AFISHA_SOURCE_URL`), потому что им делится ещё и
  // реестр свободных фотографий (`lib/imageCredits.ts`), и у него свой
  // сторож (`lib/site.test.ts`). Здесь он в списке публикаций — ССЫЛКОЙ на
  // константу, а не копией строки: поэтому литерал адреса не должен появляться
  // ни в новом владельце, ни где-либо ещё.
  it('адрес афиши написан ровно в одном месте — у владельца в lib/site.ts', () => {
    const offenders = offendersByValue([FEST_AFISHA_SOURCE_URL], [AFISHA_OWNER])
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
