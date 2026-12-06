# Сделано в сессии 12 (2026-09-02, PR #51, деплой зелёный, смоук с бокса пройден)

## Сделано в сессии 12 (2026-09-02, PR #51, деплой зелёный, смоук с бокса пройден)

- **`deploy-prod.yml`** (мандат 30.08, #223/#265): хост, пользователь и `known_hosts` — в GitHub `secrets`, `ssh-keyscan || true` убран, `StrictHostKeyChecking yes`; диагностика при падении — `systemctl show -p …` + `journalctl -o cat` с `sed`-редакцией. Порт осознанно остаётся в `vars`.
- **Подвал**: LiveInternet снят целиком (D-025), вместо него `MetrikaInformer` — штатный `ym-advanced-informer` счётчика 110809380 (D-017).
- **Keepalive/SIGTERM (G234)** — осознанно не делаем: у nginx нет `upstream { keepalive }`. Триггер возврата — появление upstream-пула или 502 в логах nginx.
- **AGENTS.md переписан**: recon-правило (D-038), «текст — файлом» (D-046), F8/F9/Low из аудита. Адреса, порты, пути и хостер вынесены; новый `docs/BOX_ACCESS.md` — процедуры без адресов.
- **G260** — `git ls-files | grep …dump/fixture/seed` пусто.
