import { fileURLToPath } from 'node:url'

import { defineConfig } from 'vitest/config'

// Тесты — на чистую логику (JSON-LD, летопись годов). Рендер страниц и работа с
// Payload сюда не входят: они требуют БД и проверяются смоуком после деплоя.
export default defineConfig({
  resolve: {
    alias: {
      // Тот же алиас, что и в `tsconfig.json`: `@payload-config` → конфиг
      // Payload. Нужен, чтобы проверять API-роуты: они берут конфиг из
      // Payload'а, а без алиаса витст такой импорт разрешить не может.
      // Добавлен в раунде промта КАРМАНА #887 (проверка разбора тела запроса
      // на настоящих маршрутах, а не на их копии).
      '@payload-config': fileURLToPath(new URL('./src/payload.config.ts', import.meta.url)),
    },
  },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
})
