// One list for everyone in the room. Read and written as a deep state; each write reaches the
// others through the relay (qatjs dev's /__qat/sync), and a write made offline merges on reconnect.
import { shared } from '@qatjs/core/sync'

/** @type {{ text: string, done: boolean }[]} */
const init = []
// (?room= opens another list: each test its own)
export const todos = shared(init, { room: new URLSearchParams(location.search).get('room') ?? 'todos', persist: 'local' })
