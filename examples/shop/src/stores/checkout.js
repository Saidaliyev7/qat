// The checkout's draft: what the customer has typed, kept for the session (persist: session) and
// across a deploy — in a live build (@qatjs/core/version/live), a newer build switched into the open page
// takes it over, migrated (11b B2, D302). The form starts from it and writes back to it.
import { store } from '@qatjs/store'

export const draft = store({
  name: 'checkout',
  // (`fullName`, not `name`: a store is a function, whose own `name` cannot be written — D302)
  state: { email: '', fullName: '', zip: '' },
  actions: {
    clear(s) {
      s.email = s.fullName = s.zip = ''
    },
  },
  persist: 'session',
})
