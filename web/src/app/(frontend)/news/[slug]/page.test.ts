import { describe, expect, it } from 'vitest'

import { generateMetadata } from './page'

// Адрес материала из параметра маршрута `/news/[slug]`.
//
// ⚠️ ЧТО ЗДЕСЯ ЛОВИМ (промт КАРМАНА #905, замер 02.12 на next 16.4.5).
//
// Параметр маршрута приходит УЖЕ ДЕКОДИРОВАННЫМ: Next декодирует его сам
// (`next/dist/shared/lib/router/utils/route-matcher.js` → `decodeURIComponent`
// для каждого параметра; `server/base-server.js` → `getRouteMatcher`), и на
// битом percent-коде отвечает 400 сам (`DecodeError`).
//
// Замер (наш собственный next из node_modules):
//
//   '/news/%25'          → params.slug = '%'      (уже декодирован)
//   '/news/%D0%BC%D1%8B' → params.slug = 'мы'     (уже декодирован)
//   '/news/%'            → DecodeError → Next отвечает 400
//
// Раньше страница декодировала параметр ВТОРЫМ разом: `decodeURIComponent(slug)`.
// Для нормального слага это безобидный no-op, а вот `/news/%25` (это корректная
// кодировка знака «%») приходил как params.slug = '%', и второй
// `decodeURIComponent('%')` бросает `URIError: URI malformed` — то есть страница
// падала 500 вместо 404 на мусорном адресе.
//
// Правило: параметр маршрута берём КАК ЕСТЬ, второй раз не декодируем.

describe('адрес материала из параметра маршрута', () => {
  it('любой параметр даёт «не найдена», а не падение', async () => {
    for (const slug of ['%', 'a%b', '%25', '%D0%BC%D1%8B', 'мы', '5', '']) {
      const meta = await generateMetadata({ params: Promise.resolve({ slug }) })
      expect(meta, `slug=${JSON.stringify(slug)}`).toEqual({ title: 'Новость не найдена' })
    }
  })

  it('второе декодирование параметра бросает — поэтому его и нет', () => {
    // Причина зафиксирована тестом: без неё «убрали decodeURIComponent, и
    // страница перестала открывать ссылки с кириллицей» выглядит правдоподобно.
    expect(() => decodeURIComponent('%')).toThrow(URIError)
    expect(() => decodeURIComponent('a%b')).toThrow(URIError)
  })
})
