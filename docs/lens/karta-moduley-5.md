# Слой 5. Инфраструктура

### Слой 5. Инфраструктура

| Что | Где | Проверка |
|---|---|---|
| Гейт PR | `.github/workflows/ci.yml` | gitleaks → importmap+types → lint → lint:css → typecheck → test → build (против эфемерной БД) |
| Выкат | `.github/workflows/deploy-prod.yml` | сборка в CI → артефакт → бокс → рестарт → смоук (маркеры из БД) |
| Секреты-зеркало | `.github/workflows/karman-grant.yml` | grant'ы комнаты `kazanskayamalmyzh` |
| Аудит зависимостей | `.github/workflows/audit-deps.yml` | по расписанию |
| Бокс | `deploy/kazanskaya.service`, `deploy/kazanskaya.env.example` | процедуры — [`BOX_ACCESS.md`](../BOX_ACCESS.md) |
| Приёмник/лента | `hotline/outbox/*.jsonl` | ленты Телефона; `hotline/presence.json` — **не коммитится** |

---
