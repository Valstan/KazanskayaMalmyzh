# Сделано в сессии 8 (25.07.2026)

## Сделано в сессии 8 (25.07.2026)

- **PR #38** — режим отмены на весь сайт: флаг `FEST_CANCELLED` в `lib/site.ts`, `CancelNotice`, выключенные `Countdown` и live-режим `/program`, `EventCancelled` в JSON-LD, offers убраны, title/description/OG/`/llms.txt` сообщают об отмене.
- **PR #40** — плашка отмены на `/map`, подпись «праздник отменён, афиша не действует».
- Оба деплоя зелёные: `/`, `/program`, `/map` — 200, `now-banner`/`status-badge` — ноль вхождений, в JSON-LD 18 `EventCancelled`.
- **Probe #061 закрыт**: в покое 804 МБ свободно; под нагрузкой на три юнита MemAvailable не падал ниже 717 МБ. Узкое место — **1 vCPU**, не память.
