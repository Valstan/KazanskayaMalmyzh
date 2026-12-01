import { describe, expect, it } from 'vitest'

import { compareVenueItems, venueIconFor, type VenueItem } from './venues'

const t = (h: number, m = 0) => Date.UTC(2026, 6, 25, h - 3, m) // Europe/Moscow

describe('порядок событий внутри площадки', () => {
  // Баг из PENDING: при одинаковом startDate «09:00–15:00 Этнопарк» шёл перед
  // «09:00 Город мастеров» — порядок зависел от ответа БД.
  it('точечное событие идёт перед длящимся при равном начале', () => {
    const items: VenueItem[] = [
      { title: 'Этнопарк', start: t(9), end: t(15) },
      { title: 'Город мастеров', start: t(9), end: null },
    ]
    expect([...items].sort(compareVenueItems).map((i) => i.title)).toEqual(['Город мастеров', 'Этнопарк'])
  })

  it('раньше начало — раньше в списке, независимо от длительности', () => {
    const items: VenueItem[] = [
      { title: 'Концерт', start: t(20), end: null },
      { title: 'Ярмарка', start: t(9), end: t(23) },
    ]
    expect([...items].sort(compareVenueItems).map((i) => i.title)).toEqual(['Ярмарка', 'Концерт'])
  })

  it('при равном начале короткое перед долгим, затем по названию', () => {
    const items: VenueItem[] = [
      { title: 'Б', start: t(11), end: t(13) },
      { title: 'А', start: t(11), end: t(13) },
      { title: 'В', start: t(11), end: t(12) },
    ]
    expect([...items].sort(compareVenueItems).map((i) => i.title)).toEqual(['В', 'А', 'Б'])
  })
})

describe('пиктограмма по названию площадки', () => {
  it.each([
    ['Городской парк и сквер', 'park'],
    ['Площадка в городском парке', 'pavilion'],
    ['Сцена в парке', 'stage'],
    ['Центральные улицы города', 'streets'],
    ['Стадион', 'stadium'],
    ['РЦКД', 'culture'],
    ['Районный дом культуры', 'culture'],
    ['Этногород', 'ethno'],
    ['Торговые ряды', 'trade'],
    ['Неизвестное место', null],
  ])('%s → %s', (name, key) => {
    expect(venueIconFor(name)).toBe(key)
  })

  // Правило «ДК» (дом культуры) не срабатывало НИКОГДА: `\b` в JS работает по
  // ASCII-«слову», кириллица в `\w` не входит, поэтому после «дк» требовалась
  // ASCII-буква или цифра. Замер на живой кодовой базе: «ДК» → null.
  it.each([
    ['ДК', 'culture'],
    ['дк', 'culture'],
    ['ДК им. Пушкина', 'culture'],
    ['Районный ДК', 'culture'],
    ['РДК', 'culture'],
    ['РДК им. Пушкина', 'culture'],
    ['дк-2', 'culture'],
    ['ДК 2', 'culture'],
  ])('сокращение дома культуры «%s» → %s', (name, key) => {
    expect(venueIconFor(name)).toBe(key)
  })

  // «дк» внутри слова — не дом культуры. Раньше правило ловило «подк2»
  // (ASCII-цифра после «дк» давала границу слова) — это был мусор, а знак
  // дома культуры не появлялся нигде.
  it.each([['дкция'], ['подкидной'], ['подк2'], ['одк']])('«%s» — не дом культуры', (name) => {
    expect(venueIconFor(name)).not.toBe('culture')
  })

  // Прописная латиница после «дк» — границу слова не рвёт (строчная буква —
  // да), поэтому прежнее поведение сохранено: «дк» с латинским хвостом знак
  // получает, как и раньше.
  it('прежнее поведение сохранено: «дк» с латинским хвостом — culture', () => {
    expect(venueIconFor('дкDocs')).toBe('culture')
  })
})
