import { ownDecorPath, yearPhotoPath, type OwnDecorFile } from './decorPhotos'
import { GALLERY_ATTRIBUTION } from './site'
import { type PhotoCredit } from './photoSources'
import { YEARS } from './years'

// Фотографии праздника из фотоархива оргкомитета Ярмарки Казанской (предоставлены
// владельцем сайта). Это собственные снимки организаторов — публикуются с общей
// подписью-атрибуцией. Файлы — web/public/decor/oa-*.jpg (ресайз+сжатие sharp).
//
// ⚠️ Подпись архива — из общего источника (`lib/site.ts` → `GALLERY_ATTRIBUTION`,
// промт КАРМАНА #1173): раньше она была написана руками здесь и ещё дважды в
// `lib/years.ts`, то есть один и тот же факт жил в трёх копиях.

// ---------- Галерея историями ----------
// Спека редизайна (design/inbox/19июля2026, §Галерея): «не сеткой, а большими
// историями — люди чаще ищут событие, чем год». История = событие праздника,
// кадры собраны из разных лет: фотоархив оргкомитета (oa-*) + фото летописи
// /years (реестр — lib/years.ts, атрибуция берётся оттуда, не дублируется).

export type StoryPhoto = {
  /** Путь к файлу относительно /public */
  src: string
  alt: string
  caption: string
  year: number
  /**
   * Источник снимка — та же форма, что и у владельца (`lib/photoSources.ts` →
   * `PhotoCredit`).
   *
   * ⚠️ Раньше здесь стояло `YearPhoto['credit']` — то есть форма бралась из
   * летописи, а у самой формы было ещё и своё объявление в этом файле
   * (`PhotoCredit`), и третий вызов — в `lib/years.ts`. Один контракт в трёх
   * объявлениях (промт КАРМАНА #0, замер 10.12).
   */
  credit: PhotoCredit
}

export type GalleryStory = {
  slug: string
  title: string
  lead: string
  photos: StoryPhoto[]
}

/**
 * Ссылка на кадр: либо СВОЙ файл фотоархива (`oa`), либо снимок летописи.
 *
 * ⚠️ Имя файла архива — ТИПОМ `OwnDecorFile`, то есть выведено из списка
 * владельца (`lib/decorPhotos.ts` → `OWN_DECOR_FILES`). Раньше здесь стояло
 * `oa: string`, а имя файла собиралось шаблоном `${ref.oa}.jpg` с приведением
 * типа `as DecorFile` — а приведение типа ОТКЛЮЧАЕТ проверку компилятора
 * (промт КАРМАНА #1448, замер 09.12).
 *
 * ⚠️ ЧТО ЭТО ДАЛО (замерено 09.12): опечатка в имени файла архива —
 *   • компилировалась (`tsc --noEmit` — 0 ошибок);
 *   • проходила ВЕСЬ набор тестов (925 тестов зелёные);
 *   • и давала битую картинку на живой странице `/gallery`, потому что файла
 *     `public/decor/<имя>.jpg` на диске не было.
 * То есть и сборка, и тесты были зелёными при красном факте — «ложный зелёный»,
 * самый дорогой класс дефекта в проверках (линза §3, стык 28).
 *
 * Теперь имя — из списка владельца, и компилятор проверяет его само. Плюс
 * `ownDecorPath` принимает `OwnDecorFile`, то есть СВОЙ файл нельзя спутать
 * со свободной фотографией (у своей нет внешнего автора).
 */
type StoryRef =
  | { oa: OwnDecorFile; caption: string; year: number }
  | { year: number; src: string }

const STORIES_RAW: { slug: string; title: string; lead: string; refs: StoryRef[] }[] = [
  {
    slug: 'shestvie',
    title: 'Карнавальное шествие',
    lead:
      'Главное действие ярмарки: делегации сёл, школ, предприятий и клубов идут по центральным улицам к стадиону — каждый год под своей темой.',
    refs: [
      { oa: 'oa-03.jpg', caption: 'Шествие у Богоявленского собора', year: 2024 },
      { year: 2025, src: 'y2025-1' },
      { year: 2025, src: 'y2025-2' },
      { year: 2023, src: 'y2023-1' },
      { year: 2022, src: 'y2022-1' },
      { year: 2022, src: 'y2022-2' },
      { year: 2016, src: 'y2016-1' },
      { year: 2015, src: 'y2015-1' },
      { year: 2015, src: 'y2015-2' },
      { year: 2011, src: 'y2011-2' },
      { year: 2010, src: 'y2010-1' },
      { year: 2010, src: 'y2010-2' },
    ],
  },
  {
    slug: 'scena',
    title: 'Сцена и открытие',
    lead: 'Открытие на стадионе, приветствия гостей, концерт — то, ради чего шествие приходит к сцене.',
    refs: [
      { oa: 'oa-05.jpg', caption: 'Открытие праздника: муфтий и благочинный', year: 2024 },
      { oa: 'oa-07.jpg', caption: 'Церемония на сцене с символикой ярмарки', year: 2024 },
      { oa: 'oa-04.jpg', caption: 'Делегации с транспарантами на сцене', year: 2024 },
      { oa: 'oa-06.jpg', caption: 'Концерт на главной сцене', year: 2024 },
      { oa: 'oa-13.jpg', caption: 'Молодёжь Малмыжа на сцене', year: 2024 },
      { year: 2016, src: 'y2016-2' },
      { year: 2011, src: 'y2011-1' },
    ],
  },
  {
    slug: 'mastera',
    title: 'Город мастеров и Этногород',
    lead: 'Ремёсла, подворья, куклы и выставки — тихая половина праздника в парке, куда приходят с детьми.',
    refs: [
      { year: 2013, src: 'y2013-1' },
      { year: 2019, src: 'y2019-1' },
      { year: 2019, src: 'y2019-2' },
      { year: 2013, src: 'y2013-2' },
    ],
  },
  {
    slug: 'nagrady',
    title: 'Награждение и гости',
    lead: 'Итоги карнавала, гран-при делегациям, почётные гости и зрители с плакатами.',
    refs: [
      { oa: 'oa-12.jpg', caption: 'Чествование лучших — вручение наград', year: 2024 },
      { oa: 'oa-09.jpg', caption: 'Организаторы и почётные гости', year: 2024 },
      { year: 2023, src: 'y2023-2' },
    ],
  },
]

function resolveRef(ref: StoryRef): StoryPhoto | null {
  if ('oa' in ref) {
    return {
      // ⚠️ Без приведения типа: имя файла — из списка владельца, и компилятор
      // проверяет, что оно есть в реестре (см. комментарий к `StoryRef`).
      src: ownDecorPath(ref.oa),
      alt: ref.caption,
      caption: ref.caption,
      year: ref.year,
      credit: { label: GALLERY_ATTRIBUTION, url: null },
    }
  }
  const photo = YEARS.find((y) => y.year === ref.year)?.photos.find((p) => p.src === ref.src)
  if (!photo) return null
  return {
    src: yearPhotoPath(photo.src),
    alt: photo.alt,
    caption: photo.caption ?? photo.alt,
    year: ref.year,
    credit: photo.credit,
  }
}

// Ссылки на несуществующие в летописи фото молча выпадают — тест
// galleryPhotos.test.ts проверяет, что таких нет.
export function galleryStories(): GalleryStory[] {
  return STORIES_RAW.map((s) => ({
    slug: s.slug,
    title: s.title,
    lead: s.lead,
    photos: s.refs.map(resolveRef).filter((p): p is StoryPhoto => p !== null),
  }))
}

export function storyRefCount(): number {
  return STORIES_RAW.reduce((n, s) => n + s.refs.length, 0)
}

// ── Атрибуция: уникальные источники ─────────────────────────────────────────

/**
 * Уникальные источники фотографий — по ССЫЛКЕ.
 *
 * ⚠️ БЫЛО — по ПОДПИСИ, и это ломало атрибуцию (замер 02.12 по реестру
 * `lib/years.ts`): подпись у постов одного паблика одна и та же («РЦКД Малмыж,
 * ВКонтакте», «Первый Малмыжский», ВКонтакте), а публикации разные. Схлопывание
 * по подписи оставляло URL первого найденного поста — и кадры из других постов
 * уезжали к чужому источнику: 9 снимков из 26 в галерее не имели в строке
 * источников своей публикации (всего 12 уезжали не на свой пост).
 *
 * Ссылка — единственный ключ источника: подпись называет паблик, а публикацию
 * различает только адрес поста. Без ссылки (фотоархив оргкомитета) ключ — сама
 * подпись: такие кадры у всех один и тот же источник.
 *
 * Правило одно на обе страницы: `/gallery` (строка источников под историей) и
 * `/istochniki-foto` (подбор по годам). Раньше они различались: вторая
 * дедуплицировала по ссылке, первая — по подписи.
 *
 * ⚠️ ФОРМА ИСТОЧНИКА — У ВЛАДЕЛЬЦА (`lib/photoSources.ts` → `PhotoCredit`).
 * Раньше она была объявлена здесь, и та же форма — ещё в двух модулях
 * (промт КАРМАНА #0, замер 10.12).
 */
export const uniqueCredits = (photos: { credit: PhotoCredit }[]): PhotoCredit[] => {
  const seen = new Set<string>()
  const result: PhotoCredit[] = []
  for (const photo of photos) {
    const { label, url } = photo.credit
    const key = url ?? `label:${label}`
    if (seen.has(key)) continue
    seen.add(key)
    result.push({ label, url })
  }
  return result
}
