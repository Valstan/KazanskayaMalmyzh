# Поле `pnpm` в `package.json` больше не читается pnpm 10.15 — переопределения держит только lockfile

- [ ] **Поле `pnpm` в `package.json` больше не читается pnpm 10.15 — переопределения держит
  только lockfile** — added 2026-12-01 (сессия 30). Каждая команда pnpm печатает:
  `[WARN] The "pnpm" field in package.json is no longer read by pnpm. The following keys were
  ignored: "pnpm.overrides", "pnpm.onlyBuiltDependencies"`. То есть `pnpm.overrides`
  (fast-uri, js-yaml, nanoid, nodemailer, undici, source-map-js, dompurify, happy-dom) и
  `pnpm.onlyBuiltDependencies` сейчас **не действуют**: их держит только записанный
  `pnpm-lock.yaml` (там переопределения есть), и потому CI с `--frozen-lockfile` зелёный.
  **Риск:** любой `pnpm install` без `--frozen-lockfile` пересоберёт lockfile без
  переопределений → вернутся уязвимости, которые они закрывали, и красный аудит
  зависимостей. **Ожидаемое решение — `pnpm-workspace.yaml` с `overrides:`** (новый дом
  настроек в pnpm 10). Не делалось в этой сессии: правка конфигурации зависимостей меняет
  lockfile, а это уже не «безопасное обслуживание кода». **Триггер: следующая правка
  зависимостей — сразу перенести overrides в `pnpm-workspace.yaml` и обновить lockfile.**
