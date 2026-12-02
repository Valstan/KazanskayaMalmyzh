import type { Access } from 'payload'

import { publishedWhere } from '../lib/publishedWhere'

// Персонал видит черновики; гость — только опубликованное.
//
// ⚠️ Правило published берётся из общего места (`lib/publishedWhere.ts`), а не
// пишется тут вторым текстом: правило доступа и правило чтения — это ОДНО и то
// же условие, и разъезжаться они не должны (разбор #832).
export const authenticatedOrPublished: Access = ({ req: { user } }) => {
  if (user) return true

  return publishedWhere()
}
