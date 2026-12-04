import React from 'react'

import { formatMoscowDate, parseDateMs } from '../../../lib/datetime'

// Дата материала — ОДНА разметка на ленту и страницу материала.
//
// ⚠️ БЫЛО ДВЕ КОПИИ (промт КАРМАНА #1188). Строка даты была написана руками и в
// ленте (`_components/PostCardList.tsx`), и на странице материала
// (`news/[slug]/page.tsx`) — побайтно одинаковыми блоками в двух файлах:
// `<time dateTime={date}>{formatMoscowDate(new Date(date))}</time>`. Правка
// одного места оставляла второе старым: например, поменять часовой пояс или
// формат — и в ленте дата одна, а на странице материала другая.
//
// Рендер прежний, побайтно: тот же элемент, тот же атрибут `dateTime`, тот же
// текст. Разница одна — неразбираемая дата.
//
// ⚠️ НЕРАЗБИРАЕМАЯ ДАТА — ОТСУТСТВИЕ ДАТЫ, А НЕ ПАДЕНИЕ СТРАНИЦЫ (замер
// 04.12). `Intl.DateTimeFormat.format()` на «некорректной дате» бросает
// `RangeError: Invalid time value` — то есть один испорченный `date` в записи
// ронял бы всю ленту `/news` и страницу материала (500 на публичной странице).
// Правило «пустое и неразбираемое — отсутствие даты» у проекта уже есть
// (`lib/datetime.ts` → `parseDateMs`), и здесь оно применяется то же.
export function PostDate({ date }: { date?: string | null }) {
  const ms = parseDateMs(date)
  if (ms === null) return null
  return <time dateTime={date as string}>{formatMoscowDate(new Date(ms))}</time>
}
