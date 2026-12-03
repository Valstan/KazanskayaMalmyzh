import type { Access } from 'payload'

import { hasRole } from './roles'

// Админ читает/правит всех; обычный пользователь — только свою запись.
// Проверка роли — общая (`access/roles.ts`), а не своя копия в каждом правиле.
export const adminOrSelf: Access = ({ req: { user } }) => {
  if (!user) return false
  if (hasRole(user, 'admin')) return true
  return {
    id: {
      equals: user.id,
    },
  }
}
