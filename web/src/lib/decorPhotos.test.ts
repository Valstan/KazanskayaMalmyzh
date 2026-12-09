import { existsSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { DECOR_FILES, decorPath, OWN_DECOR_FILES, yearPhotoPath, type DecorFile } from './decorPhotos'
import { IMAGE_CREDITS } from './imageCredits'
import { handWrittenImageNames, ruleOffenders } from './testSupport'
import { YEARS } from './years'

// Файлы оформления сайта — один владелец (промт КАРМАНА #1414, замер 08.12).
//
// ⚠️ ЧТО БЫЛО. Правило «как устроен адрес файла изображения» было написано руками
// в ТРЁХ видах:
//
//   • `app/(frontend)/_components/Hero.tsx` — `url(/decor/${image}.jpg)`;
//   • `lib/galleryPhotos.ts` — `/decor/${ref.oa}.jpg`;
//   • остальные места — полный путь литералом.
//
// Разъезд был МОЛЧАЛИВЫМ: опечатка в пути = картинка 404, и ни сборка, ни тесты
// этого не видели. А набора файлов сайта не знал вообще никто — «какие картинки
// у сайта» был известен только каталогу `web/public/decor`.
//
// ⚠️ ЧТО ПРОВЕРЯЕМ (линза §3, стыки 28/31 — сторож смотрит ФАКТ, а не написание):
//
//   1. реестр владельца совпадает с каталогом `public/decor` В ОБЕ СТОРОНЫ —
//      файл на диске без записи (новая картинка, которую никто не описал) и
//      запись без файла (опечатка или удалённый файл);
//   2. каждая свободная фотография, которую показывает сайт, есть в реестре
//      атрибуции (`lib/imageCredits.ts`) — то есть лицензия CC BY-SA соблюдена;
//   3. в коде нет ручного пути к картинке: адрес берётся у владельца;
//   4. снимки летописи: имя файла есть на диске, а каждый файл — чей-то src.
//
// ⚠️ ГРАНИЦЫ НАЗВАНЫ ЧЕСТНО:
//
//   • CSS (`festive.css`) в разбор не попадает — это не TypeScript, и модуль-владелец
//     туда не завести. Имена двух рамок (`folk-floral-frame-v2.webp`,
//     `merchant-frame-v2.webp`) в реестре есть, но тип их не проверяет.
//   • Миграции и `payload-types.ts` не участвуют: схема БД и генерируемые типы —
//     не «файлы оформления».
//   • Проверка «путь не написан руками» смотрит ТОЛЬКО строковые литералы с
//     `/decor/` или `/years/`; шаблонные строки владельца (`/decor/${file}`) в
//     нём не считаются нарушением, потому что сам владелец — их источник.

const SRC_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const WEB_ROOT = resolve(SRC_ROOT, '..')
const DECOR_DIR = join(WEB_ROOT, 'public', 'decor')
const YEARS_DIR = join(WEB_ROOT, 'public', 'years')

/** Все файлы оформления на диске — по каталогу (факт, а не список руками). */
const decorFilesOnDisk = (dir: string, prefix = ''): string[] => {
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) out.push(...decorFilesOnDisk(join(dir, entry.name), rel))
    else out.push(rel)
  }
  return out
}

describe('файлы оформления сайта — в одном месте', () => {
  it('реестр владельца совпадает с каталогом — в обе стороны', () => {
    const onDisk = decorFilesOnDisk(DECOR_DIR).sort()
    const declared = [...DECOR_FILES].sort()

    // Файл на диске без записи в реестре — новая картинка, которую никто не
    // описал: она не попадёт ни в реестр атрибуции, ни под проверку компилятора.
    expect(declared.filter((f) => !onDisk.includes(f))).toEqual([])
    // Запись без файла на диске — опечатка или удалённый файл: на сайте будет
    // ровно то, о чём запись в реестре.
    expect(onDisk.filter((f) => !declared.includes(f as DecorFile))).toEqual([])
  })

  it('каждый файл реестра реально есть на диске', () => {
    const missing = DECOR_FILES.filter((f) => !existsSync(join(DECOR_DIR, f)))
    expect(missing).toEqual([])
  })

  it('свободная фотография, которую показывает сайт, — в реестре атрибуции', () => {
    // ⚠️ СМЫСЛ ПРОВЕРКИ. Файл, которого нет в `OWN_DECOR_FILES`, — свободная
    // фотография: у неё есть внешний автор и лицензия, и она обязана быть в
    // `lib/imageCredits.ts`. Обратная сторона: своя фотография в реестре
    // атрибуции — лишняя запись (автор не указан, а «Автор: …» печатается
    // читателю).
    const own = new Set<string>(OWN_DECOR_FILES)
    const attributed = new Set(IMAGE_CREDITS.map((c) => c.file))

    const freeWithoutAttribution = DECOR_FILES.filter((f) => !own.has(f) && !attributed.has(f))
    expect(freeWithoutAttribution).toEqual([])

    const ownWithAttribution = OWN_DECOR_FILES.filter((f) => attributed.has(f))
    expect(ownWithAttribution).toEqual([])
  })

  it('в реестре атрибуции — только реальные файлы оформления', () => {
    // Реестр атрибуции — про ВНЕШНИЕ фотографии. Файл, которого нет на диске,
    // означал бы ссылку на источник без самой фотографии.
    const unknown = IMAGE_CREDITS.filter((c) => !DECOR_FILES.includes(c.file))
    expect(unknown.map((c) => c.file)).toEqual([])
  })

  it('адрес картинки не пишется руками вне владельца', () => {
    // ⚠️ ОБХОД — ВЕСЬ `src/`, а не рукописный список файлов (линза §3, стык 34:
    // «сторож по списку проверяет ровно то место, где копий и не было»).
    // Список файлов здесь означал бы, что новая страница обойдёт проверку молча.
    //
    // ⚠️ ЛОВИМ ТОЛЬКО КАРТИНКИ — литерал с расширением. Адреса СТРАНИЦ
    // (`/years/2024`, `/news`) — законные и живут в своих местах; правило про
    // них — другое (маршруты сайта), и в этот сторож оно не входит.
    const offenders = ruleOffenders(
      SRC_ROOT,
      (code) => /['"`]\/(?:decor|years)\/[^'"`]*\.(?:jpg|jpeg|png|webp)['"`]/.test(code),
      { allowed: [join(SRC_ROOT, 'lib', 'decorPhotos.ts')] },
    )
    expect(offenders).toEqual([])
  })

  it('имя файла картинки, названное руками, — это файл, который ЕСТЬ на диске', () => {
    // ⚠️ ЗАЧЕМ ИМЕННО ЭТА ПРОВЕРКА (промт КАРМАНА #1448, замер 09.12).
    //
    // Проверка выше («адрес не пишется руками») ловит литерал полного пути —
    // `'/decor/имя.jpg'`. Но адрес собирает и ХЕЛПЕР: `decorPath('имя.jpg')`,
    // `yearPhotoPath('имя')`. Такой вызов проверка выше НЕ ловила, а это и есть
    // «имя файла написано руками».
    //
    // Замерено 09.12 — две формы, обе молчаливые:
    //   • `lib/galleryPhotos.ts` — `decorPath(\`${ref.oa}.jpg\` as DecorFile)`:
    //     имя руками, а приведение типа ОТКЛЮЧАЛО проверку компилятора;
    //   • `app/(frontend)/page.tsx` — `yearPhotoPath('y2024-2')`: имя руками.
    //
    // Обе давали одно и то же: **битая картинка на живой странице при зелёной
    // сборке и зелёных тестах**. Замерено: подставленный `oa-99` компилировался
    // (tsc — 0 ошибок), 925 тестов были зелёными, а `public/decor/oa-99.jpg`
    // на диске не было. То же — с `y9999-9` на главной странице.
    //
    // ⚠️ ЧТО ПРОВЕРЯЕМ — ФАКТ, А НЕ НАПИСАНИЕ (линза §3, стыки 28/31): имя файла
    // сверяется с КАТАЛОГОМ на диске, а не с тем, как оно «похоже» на другие.
    // Поэтому проверка ловит и опечатку, и удалённый файл, и переименование.
    const named = handWrittenImageNames(SRC_ROOT, ['decorPath', 'ownDecorPath', 'yearPhotoPath'])
    const missing: string[] = []
    for (const { file, helper, name } of named) {
      // Адрес собирается хелпером: `/decor/<файл>` либо `/years/<имя>.jpg`.
      const onDisk =
        helper === 'yearPhotoPath'
          ? join(YEARS_DIR, `${name}.jpg`)
          : join(DECOR_DIR, name)
      if (!existsSync(onDisk)) missing.push(`${file} → ${helper}('${name}')`)
    }
    expect(missing).toEqual([])
  })

  it('имя файла летописи, названное руками, — снимок ИЗ ЛЕТОПИСИ', () => {
    // ⚠️ ВТОРАЯ СТОРОНА ТОГО ЖЕ ПРАВИЛА. Файл может лежать на диске и при этом
    // не принадлежать ни одному году: тогда страница показывает снимок, которого
    // нет в летописи, — то есть «свой» файл без своего года (атрибуция и год
    // молчат). Поэтому имя сверяется не только с каталогом, но и с ДАННЫМИ
    // летописи: снимок должен быть объявлен в каком-то году.
    //
    // Это ровно тот класс, что закрывали для файлов оформления (линза §3,
    // стык 28): правило проверяло одну сторону, а вторая оставалась дырой.
    const chronicle = new Set(YEARS.flatMap((y) => y.photos.map((p) => p.src)))
    const named = handWrittenImageNames(SRC_ROOT, ['yearPhotoPath'])
    const orphans = named
      .filter(({ name }) => !chronicle.has(name))
      .map(({ file, name }) => `${file} → yearPhotoPath('${name}')`)
    expect(orphans).toEqual([])
  })

  it('владелец не переэкспортируется из другого модуля', () => {
    // Второй путь импорта — тот же класс, что закрывали для рубрик (#1145) и
    // правила published (#1307): переэкспорт дал бы правилу второй вход.
    const offenders = ruleOffenders(
      SRC_ROOT,
      (code) => /export\s+\*\s+from\s+['"][^'"]*decorPhotos['"]/.test(code),
      { allowed: [join(SRC_ROOT, 'lib', 'decorPhotos.ts')] },
    )
    expect(offenders).toEqual([])
  })

  it('выход адреса — побайтно прежний', () => {
    // Адрес не должен измениться ни на символ: это тот же файл по тому же пути.
    expect(decorPath('hero-fair.jpg')).toBe('/decor/hero-fair.jpg')
    expect(decorPath('guides/crafts.webp')).toBe('/decor/guides/crafts.webp')
    expect(decorPath('logo.png')).toBe('/decor/logo.png')
    expect(yearPhotoPath('y2024-2')).toBe('/years/y2024-2.jpg')
    expect(yearPhotoPath('y2026-afisha')).toBe('/years/y2026-afisha.jpg')
  })
})

describe('снимки летописи — имя файла есть на диске', () => {
  it('у каждого снимка года есть файл', () => {
    const missing: string[] = []
    for (const year of YEARS) {
      for (const photo of year.photos) {
        if (!existsSync(join(YEARS_DIR, `${photo.src}.jpg`))) missing.push(`${year.year}/${photo.src}`)
      }
    }
    expect(missing).toEqual([])
  })

  it('каждый файл летописи принадлежит какому-то году', () => {
    // Файл, которого нет ни в одном году, — либо мусор в каталоге, либо
    // потерянный снимок: страница года на него не ссылается.
    const used = new Set(YEARS.flatMap((y) => y.photos.map((p) => `${p.src}.jpg`)))
    const orphans = readdirSync(YEARS_DIR)
      .filter((f) => f.endsWith('.jpg') && !used.has(f))
      .sort()
    expect(orphans).toEqual([])
  })
})
