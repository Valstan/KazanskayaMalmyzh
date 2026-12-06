# Красный прогон для `pnpm build` и Assemble bundle

- [x] **Красный прогон для `pnpm build` и Assemble bundle** (2026-07-30): устроены на одноразовой ветке `chore/gate-red-runs`. Build — `node:fs` в клиентском компоненте (lint и typecheck прошли, упала только сборка: `UnhandledSchemeError`), run 30529293668. Assemble — сдвинутый `outputFileTracingRoot`, шаг нашёл `server.js` по пути `.next/standalone/web/server.js` и остановил деплой, run 30529746452; шаги доставки на прод на время прогона были отключены `if: false`, боевой сайт не затрагивался. Ветка удалена.
