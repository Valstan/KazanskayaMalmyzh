import type { CollectionBeforeChangeHook } from 'payload'

import { PUBLISHED_AT_FIELD } from '../fields/publishedAt'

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
    //
    // ⚠️ Имя поля — из общего модуля (`fields/publishedAt.ts`), а не написано
    // руками (промт КАРМАНА #1161). Здесь оно пишется В ЗАПИСЬ: если коллекция
    // объявит поле под другим именем, Payload тихо выбросит неизвестное
    // свойство — дата публикации просто не поставится, а лента (сортировка по
    // этому полю) будет молча разъезжаться.
    if (originalDoc?.[PUBLISHED_AT_FIELD]) return data
    if (req.data && !req.data[PUBLISHED_AT_FIELD]) {
      return {
        ...data,
        [PUBLISHED_AT_FIELD]: new Date(),
      }
    }
  }

  return data
}
