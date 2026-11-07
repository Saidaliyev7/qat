// The notes: a vault store, shared by the user's devices. `persist: 'vault'` keeps them sealed
// (AES-256-GCM) on this device and on the server; `sync: true` sends each edit, sealed, through the
// relay (qatjs dev's /__qat/sync) to the user's other devices, where it merges. Every field is a
// secret: the compiler stops a flow of one to the server, a URL, a log or storage (docs/secrets.md).
import { store } from '@qatjs/store'
import { configure } from '@qatjs/vault'

// (?space= keeps one demo's vault apart from another's on the same dev server: each test its own)
const space = new URLSearchParams(location.search).get('space')
if (space) configure({ url: '/__qat/vault/' + space })

/** @type {{ id: string, text: string }[]} */
const items = []

export const notes = store({
  name: space ? 'notes-' + space : 'notes',
  state: { items },
  actions: {
    add: (s, /** @type {string} */ text) => s.items.push({ id: crypto.randomUUID(), text }),
    remove: (s, /** @type {string} */ id) => s.items.splice(s.items.findIndex((n) => n.id === id), 1),
  },
  persist: 'vault',
  sync: true,
})
