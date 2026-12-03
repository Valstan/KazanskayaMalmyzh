import type { Access } from 'payload'

import { hasRole } from './roles'

// Серверный write-authz: только персонал (admin/editor), НЕ «любой authenticated».
// Это и есть pool #015 — серверный access должен 1:1 совпадать с клиентским edit-гейтом.
// Проверка роли — общая (`access/roles.ts`), а не своя копия в каждом правиле.
export const adminOrEditor: Access = ({ req: { user } }) => hasRole(user, 'admin', 'editor')
