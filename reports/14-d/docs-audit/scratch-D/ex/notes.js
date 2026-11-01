import { store } from '@qat/store'
const items = []
export const notes = store({ name: 'notes', state: { items }, actions: {}, persist: 'vault', sync: true })
export const plain = store({ name: 'p', state: { a: 1 }, persist: 'vault' })
