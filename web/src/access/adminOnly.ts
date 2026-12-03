import type { Access } from 'payload'

import { hasRole } from './roles'

// Только администратор. Проверка роли — общая (`access/roles.ts`), а не своя
// копия в каждом правиле.
export const adminOnly: Access = ({ req: { user } }) => hasRole(user, 'admin')
