// Reached only from the admin page: absent from every build without /admin.
import { store } from '@qatjs/store'

export const users = store({
  name: 'ADMIN_USERS_STORE',
  state: { list: [{ id: 1, name: 'ADMIN_ONLY_MARKER Ayla' }, { id: 2, name: 'Rauf' }] },
  actions: {
    remove(s, id) {
      s.list = s.list.filter((u) => u.id !== id)
    },
  },
})
