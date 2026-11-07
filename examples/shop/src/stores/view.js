// The catalog's view mode: a scoped store (additions §4.2) — one instance per catalog layout,
// provided by it and injected by the product list; it goes away with the layout.
import { store } from '@qatjs/store'

export const View = Symbol('view')
export const viewStore = () =>
  store.scoped({
    name: 'view',
    state: { mode: 'grid' },
    actions: {
      toggle(s) {
        s.mode = s.mode === 'grid' ? 'list' : 'grid'
      },
    },
  })
