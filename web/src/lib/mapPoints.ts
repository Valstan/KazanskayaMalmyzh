// Типы объектов на карте фестиваля — ОДИН источник.
//
// ⚠️ ПОЧЕМУ ОТДЕЛЬНЫЙ МОДУЛЬ (промт КАРМАНА #887): список типов и подписи
// были продублированы в двух местах — в селекте админки
// (`globals/FestivalMap.ts`) и в подписях публичной карты
// (`app/(frontend)/map/page.tsx`). Расхождение копий было молчаливым: новый
// тип, добавленный в админке, на публичной карте оставался без подписи — то
// есть это выглядело как «просто не подписали», а не как поломка. Теперь
// селект админки и подпись на карте берутся отсюда.
//
// `publicLabel` — подпись на публичной карте. У типа «Другое» она пустая:
// карта показывает «Название — Тип», и для «Другого» дописывать было нечего
// (так было раньше — видимый вывод сохранён).

export const MAP_POINT_TYPES = [
  { value: 'stage', label: 'Сцена', publicLabel: 'Сцена' },
  { value: 'food', label: 'Еда', publicLabel: 'Еда' },
  { value: 'entrance', label: 'Вход', publicLabel: 'Вход' },
  { value: 'parking', label: 'Парковка', publicLabel: 'Парковка' },
  { value: 'wc', label: 'Туалеты', publicLabel: 'Туалеты' },
  { value: 'medical', label: 'Медпункт', publicLabel: 'Медпункт' },
  { value: 'other', label: 'Другое', publicLabel: '' },
] as const

export type MapPointType = (typeof MAP_POINT_TYPES)[number]['value']

/** Опции селекта в админке — из того же источника, что и подписи на карте. */
export const MAP_POINT_OPTIONS = MAP_POINT_TYPES.map((type) => ({
  label: type.label,
  value: type.value,
}))

/**
 * Подпись типа на публичной карте. Пустая строка — «ничего не дописывать»
 * (так ведёт себя и неизвестный тип: раньше `TYPE_LABEL[p.type]` был
 * `undefined`, и дописывать было нечего).
 */
export const mapPointPublicLabel = (type: string): string =>
  MAP_POINT_TYPES.find((known) => known.value === type)?.publicLabel ?? ''
