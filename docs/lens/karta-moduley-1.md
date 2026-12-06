# Слой 1. Страницы (`web/src/app/(frontend)/`)

### Слой 1. Страницы (`web/src/app/(frontend)/`)

| Маршрут | Файл | Что показывает | Источник данных |
|---|---|---|---|
| `/` | `page.tsx` | Главная: герой, память о ярмарке, форма подписки. **Отсчёта и ленты новостей нет** — см. §3.13 | — (страница из БД не читает ничего) |
| `/program` | `program/page.tsx` | Афиша событий; live-режим «сейчас идёт/далее» (±36 ч) | `Events` |
| `/map` | `map/page.tsx` | Карта площадок, группировка и иконки по названию площадки | глобал `FestivalMap` |
| `/gallery` | `gallery/page.tsx` | Фотолетопись | `Gallery` + `Media` |
| `/news`, `/news/[slug]` | `news/` | Новостная лента и заметка. **Пункт `/news` скрыт из меню**, пока лента пуста | `Posts` |
| `/years`, `/years/[year]` | `years/` | Летопись годов 2017–2025: темы, фото, абзацы | `lib/years.ts` + `Media` |
| `/history` | `history/page.tsx` | История ярмарки (текст) | текст в странице, картинка — `public/decor/` |
| `/privacy` | `privacy/page.tsx` | Уведомление об обработке данных, счётчики, способы отказа | — |
| `/profile` | `profile/page.tsx` | Профиль жителя: вход через ЕСА, факты о себе, удаление профиля | `Visitors`, `VisitorFacts` |
| `/istochniki-foto` | `istochniki-foto/page.tsx` | Источники фотографий (Commons + фотоархив оргкомитета) | `lib/imageCredits.ts`, `lib/galleryPhotos.ts` |

Служебное: `app/sitemap.ts`, `app/robots.ts`, `app/llms.txt/route.ts`.
Общий каркас — `layout.tsx`: шрифты темы, шапка (`SiteNav`), баннер отмены, подвал (счётчик,
источники фото, конфиденциальность), `Metrika`. Компоненты — `_components/`.
