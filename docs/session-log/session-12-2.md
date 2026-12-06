# Ноу-хау сессии 12, часть вторая

## Ноу-хау сессии 12, часть вторая

- **GitHub по HTTPS с dev-машины рвался (TLS handshake timeout)** — обход: `ssh -N -D 127.0.0.1:1080 GONBA` и `https_proxy=socks5h://127.0.0.1:1080`.
- **Миграция против прод-БД без локального Postgres:** туннель `ssh -N -L 15432:127.0.0.1:5432 -o ProxyJump=GONBA sabantuy`, `DATABASE_URL` с бокса с заменой хоста, `NODE_ENV=production PAYLOAD_MIGRATING=true`, `payload migrate:create --skip-empty` → `payload migrate`.
- Два PR, дописывающие один и тот же хвост `globals.css`, сливаются с конфликтом и могут «поделить» закрывающую скобку `@media`.
