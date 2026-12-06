# Стык 1 — Флаг режима → почти весь сайт

1. **Флаг режима → почти весь сайт.** `FEST_CANCELLED` в `lib/site.ts` гасит обратный отсчёт,
   live-режим `/program`, переводит JSON-LD в `EventCancelled`, меняет заголовки и тексты
   (`layout.tsx`, `page.tsx`). Назначение новой даты = правка `FEST_DATE_*` + `FEST_CANCELLED = false`
   + возврат CTA в меню (см. `AGENTS.md` §Режим сайта).
