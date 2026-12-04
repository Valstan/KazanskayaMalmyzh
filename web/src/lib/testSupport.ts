import { readdirSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * Исходники проекта для сторожей — ОДНО место.
 *
 * ⚠️ ПОЧЕМУ ОТДЕЛЬНЫЙ МОДУЛЬ (промт КАРМАНА #1145). Помощник «перечислить
 * файлы исходников» был написан РУКАМИ в пяти тестах-сторожах
 * (`lib/datetime.test.ts`, `lib/errors.test.ts`, `lib/published.test.ts`,
 * `lib/venues.test.ts`, `hooks/revalidate.test.ts`) — пять одинаковых копий.
 * Правка правила обхода (например, «исключать `.tsx`») оставляла четыре копии
 * старыми, и сторож проверял не то, что думал: тот же класс расхождения, что
 * проект уже сводил к одному месту для правил проекта.
 *
 * Модуль — только для тестов: в рантайме сайта не импортируется.
 */
export const sourceFiles = (dir: string): string[] => {
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = resolve(dir, entry.name)
    if (entry.isDirectory()) out.push(...sourceFiles(full))
    else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) out.push(full)
  }
  return out
}
