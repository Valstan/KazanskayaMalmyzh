# Слой 2. API-роуты (`web/src/app/api/`)

### Слой 2. API-роуты (`web/src/app/api/`)

| Маршрут | Назначение | Примечание |
|---|---|---|
| `/api/ingest/posts` | Приёмник постов ВК (публикация новостей) | Ключ `INGEST_GATEWAY_KEY`, зеркалится в комнату КАРМАНА |
| `/api/notify/subscribe` → `confirm` → `unsubscribe` | Подписка на новости, подтверждение, отписка | Двойная оптика (email + подтверждение) |
| `/api/auth/esa/login` → `callback` → `logout` | Вход/выход через ЕСА (OIDC, RS256, PKCE S256) | Сессия в cookie `__Host-kazanskaya_session` |
| `/api/profile/facts`, `/api/profile/delete` | Факты о жителе и удаление профиля | Права — по `sub` из токена |

Админка и REST/GraphQL Payload — `app/(payload)/`.
