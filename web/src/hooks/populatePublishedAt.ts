import type { CollectionBeforeChangeHook } from 'payload'

// Дата публикации ставится ОДИН раз — при создании записи.
//
// ⚠️ Почему нельзя переставлять её на каждой правке: лента новостей сортируется
// по `-publishedAt` (`lib/posts.ts`), а `toCard` показывает `date ?? publishedAt`.
// Если правка заголовка сбрасывает дату на «сейчас», старая новость взлетает на
// верх ленты и выглядит свежей.
//
// Раньше условие смотрело только на `req.data.publishedAt` — то есть на
// ПРИСЛАННЫЕ поля, а не на запись. При частичном обновлении поля `publishedAt`
// в данных нет, и хук ставил `new Date()` — дата публикации переписывалась.
// Это не гипотетика: приёмник ВК (`lib/ingest.ts`) кладёт
// `publishedAt: input.publishedAt || input.date || undefined`, и повторная
// доставка поста без даты обнуляла дату публикации уже существующей записи.
//
// Теперь дата, которая в записи УЖЕ стоит, не трогается: `originalDoc` в
// beforeChange — текущее состояние записи (Payload 3.90.1:
// `dist/collections/operations/utilities/update.js` — `originalDoc` собирается
// из `docWithLocales` до вызова хуков).
export const populatePublishedAt: CollectionBeforeChangeHook = ({ data, operation, originalDoc, req }) => {
  if (operation === 'create' || operation === 'update') {
    // Дата уже стоит — не перебиваем её ни правкой, ни повторной доставкой.
    if (originalDoc?.publishedAt) return data
    if (req.data && !req.data.publishedAt) {
      return {
        ...data,
        publishedAt: new Date(),
      }
    }
  }

  return data
}
