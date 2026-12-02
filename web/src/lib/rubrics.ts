// Рубрики новостей — ОДИН источник.
//
// ⚠️ ПОЧЕМУ ОТДЕЛЬНЫЙ МОДУЛЬ (промт КАРМАНА #905, замер 02.12). Список рубрик
// был написан ТРИЖДЫ:
//
//   • `collections/Posts.ts` — опции селекта в админке (значение + подпись);
//   • `lib/posts.ts` — `RUBRIC_LABEL` (подпись для ленты и страницы материала);
//   • `lib/ingest.ts` — `RUBRICS` (значения, которые принимает приёмник ВК).
//
// Расхождение копий было МОЛЧАЛИВЫМ — ровно как с типами объектов карты
// (разбор #887): новая рубрика, добавленная в админке, не появлялась ни в
// подписях ленты (материал остался без рубрики), ни в списке приёмника (тот
// отвечал конвейеру «unknown rubric» и терял догадку классификатора).
//
// Модуль — лист: он ничего не импортирует. Иначе возник бы круг импортов
// (коллекция → правило → конфиг Payload → коллекция) — ровно то, из-за чего
// правило published живёт в отдельном `lib/publishedWhere.ts` (см. там же
// объяснение про круг).

/** Рубрика: значение (в базе и в URL-контракте приёмника) и подпись (человек). */
export const RUBRICS = [
  { value: 'festival', label: 'Праздник' },
  { value: 'prep', label: 'Подготовка и заявки' },
  { value: 'crafts', label: 'Ремёсла и мастера' },
  { value: 'culture', label: 'Культура района' },
  { value: 'history', label: 'История' },
  { value: 'other', label: 'Другое' },
] as const

export type Rubric = (typeof RUBRICS)[number]['value']

/** Значения рубрик — приёмнику и проверкам. */
export const RUBRIC_VALUES: readonly Rubric[] = RUBRICS.map((rubric) => rubric.value)

/**
 * Подпись рубрики — для ленты и страницы материала.
 *
 * Тип — `Record<string, string>`, а не `Record<Rubric, string>`: подпись ищется
 * по строке из базы (тип у поля — `string`), и индекс по произвольной строке
 * должен оставаться возможным. Пропущенная рубрика даёт `undefined` — то есть
 * «не дописывать», а не пустую подпись.
 */
export const RUBRIC_LABEL: Record<string, string> = Object.fromEntries(
  RUBRICS.map((rubric) => [rubric.value, rubric.label]),
)

/** Опции селекта в админке — из того же источника, что и подписи. */
export const RUBRIC_OPTIONS = RUBRICS.map((rubric) => ({ label: rubric.label, value: rubric.value }))
