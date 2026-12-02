import type { Field } from 'payload'

// Простой slug-хелпер без внешних зависимостей. Юникод-aware (\p{L}\p{N}),
// поэтому кириллический заголовок даёт кириллический slug — это ок для IDN-сайта
// (казанская.вмалмыже.рф). Если slug задан вручную — нормализуем его; иначе берём из
// fieldToUse (по умолчанию title).
export const formatSlug = (value: string): string =>
  value
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{N}-]+/gu, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')

/**
 * Запасной слаг для заголовка, в котором нет ни букв, ни цифр («🎉», «???»).
 *
 * ⚠️ ЗАЧЕМ (промт КАРМАНА #887, замер 02.12): `formatSlug` на таком заголовке
 * даёт ПУСТУЮ строку. Пустой слаг — это не адрес, а его отсутствие: материал
 * не открывается по ссылке, а ссылка из ленты вела на `/news/` (на ленту).
 * Пустым слаг быть не должен.
 *
 * Слаг детерминированный: один и тот же заголовок — один и тот же адрес
 * (иначе перезапись материала ломала бы ссылку, а ссылка — публичный
 * контракт). Хэш — FNV-1a, без единого импорта: модуль попадает и в
 * админку (клиентский бандл), где `node:crypto` недоступен.
 */
export const fallbackSlug = (source: string, prefix: string): string => {
  let hash = 0x811c9dc5
  for (let i = 0; i < source.length; i += 1) {
    hash ^= source.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return `${prefix}-${hash.toString(16).padStart(8, '0')}`
}

export const slugField = (fieldToUse = 'title'): Field => ({
  name: 'slug',
  type: 'text',
  index: true,
  label: 'Slug (адрес в URL)',
  admin: {
    position: 'sidebar',
    description: 'Заполняется автоматически из заголовка. Можно переопределить вручную.',
  },
  hooks: {
    beforeValidate: [
      ({ value, data, collection }) => {
        // Порядок источников: ручной слаг → заголовок → запасной токен.
        //
        // ⚠️ ЧТО ИЗМЕНИЛОСЬ (промт КАРМАНА #887, замер 02.12). Раньше ручной
        // слаг проверялся ПЕРВЫМ, и если он «обнулялся» нормализацией («!!!»,
        // «   », одни эмодзи), то заголовок уже не смотрели — слаг оставался
        // ПУСТЫМ. Пустой слаг означает «у материста нет адреса»: ссылка из
        // ленты вела на `/news/` (на ленту), а сам материал не открывался.
        // Теперь пустое значение слага — это «слага нет», и берётся заголовок;
        // если и он без букв и цифр — детерминированный запасной адрес.
        const manual = typeof value === 'string' ? value : ''
        const title = typeof data?.[fieldToUse] === 'string' ? data[fieldToUse] : ''

        const fromManual = formatSlug(manual)
        if (fromManual) return fromManual

        const fromTitle = formatSlug(title)
        if (fromTitle) return fromTitle

        const raw = manual || title
        if (!raw) return value
        return fallbackSlug(raw, collection?.slug ?? 'material')
      },
    ],
  },
})
