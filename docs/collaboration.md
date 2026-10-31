# Collaboration

State that several people share, and that merges after time offline. Everything here is opt-in,
and nothing in it sends data anywhere but your own server.

## Shared documents: `qat/sync`

`shared(initial, { room })` is a deep store that everyone in `room` shares. You read and write it
as you would a deep `state`:

```js
// src/todos.js
import { shared } from 'qat/sync'

export const todos = shared([], { room: 'todos' })
```

```jsx
// src/app.qx
import { room } from 'qat/sync'
import { todos } from './todos.js'

export default function App() {
  let text = state('')
  const r = room(todos)
  return (
    <main>
      <p class="status">{r.status()}{r.pending() ? ` · ${r.pending()} to send` : ''}</p>
      <form on:submit|prevent={() => todos.push({ text, done: false })}>
        <input aria-label="New todo" bind:value={text} />
      </form>
      <ul>
        {for (const t of todos)}
          <li key={t}><input type="checkbox" checked={t.done} on:change={(e) => (t.done = e.currentTarget.checked)} /> {t.text}</li>
        {/for}
      </ul>
    </main>
  )
}

<style>
.status { color: #555; }
</style>
```

Each write is an operation. Your app's relay passes it to everyone in the room. Writes made offline
queue up (`r.pending()`); on reconnect they are sent, and what others wrote meanwhile comes in.
Every client ends with the same document.

How concurrent writes merge:

- **An object** is a map of last-writer-wins registers. If two people write one key at once, the
  later write wins. `delete` is a write too. Keys keep the order they arrived in, which can differ
  between clients; when order matters, use an array.
- **An array** is a sequence. An insert lands right after the element it was made after;
  concurrent inserts at the same place come newest first. A removed element leaves a tombstone, so
  an insert made after it keeps its place. `a[i] = v` replaces that element, and a concurrent
  removal wins over it.
- **A value you write is copied in.** Its objects and arrays become parts of the document, so
  editing your original afterwards changes nothing.

The CRDT is Qat's own. Yjs is 29 kB gzip; Loro and Automerge ship over 1 MB of WASM. `qat/sync` is
2.2 kB gzip with its CRDT (665 B of that).

### Options

| Option | |
|---|---|
| `room` | the room's name: everyone who opens it shares one document |
| `version` | the document's version (default 1); see below |
| `migrate` | `{ 2: (doc) => … }`: run, as ordinary writes, by the first client of that version to join |
| `persist: 'local'` | keep the document and its queued writes in localStorage, so a reload offline keeps them |
| `url` | the relay, if not this origin's `/__qat/sync` |

### Versions

A room has a version. The first client of a newer version raises it and runs its `migrate` steps.
Clients of an older version, and any that join later, are then `outdated`: they stop merging, so
an old shape never mixes with a new one.

```js
// src/board.js
import { shared } from 'qat/sync'

export const board = shared({ title: '', cards: [] }, {
  room: 'board',
  version: 2,
  migrate: { 2: (doc) => (doc.archived = []) },
})
```

### Who else is here

`room(doc)` tells you where the room stands and who else is in it:

| | |
|---|---|
| `status()` | `'connecting'`, `'open'`, `'offline'` (writes queue up), `'outdated'`, `'denied'` |
| `pending()` | your writes the relay has not confirmed yet |
| `present(state)` | send your presence to the others (a name, a cursor); `null` to leave |
| `others()` | the others' presence, by client |
| `me` | this client's id in the room |

Presence is opt-in: nothing is sent until you call `present()`. It is never stored.

### Server rendering

On a server-rendered route, `shared()` renders the relay's latest state, and the page carries it so
the browser starts from the same state. Such a page is sent as `Cache-Control: private, no-store`,
so it never lands in a shared cache. A static route cannot use `qat/sync` (`QX-SYNC-STATIC`): its
page is built once, and a shared document changes after that.

## The relay

`qat dev` and `qat preview` serve a relay at `/__qat/sync`, with rooms kept in
`node_modules/.qat/sync`. In production, `@qat/sync-server` is the reference relay. Attach it to
your own server:

```js
// server.js
import { createServer } from 'node:http'
import { attach, file, relay } from '@qat/sync-server'

const rooms = relay({ store: file('./rooms'), cap: 5e6 })
const server = createServer((req, res) => res.writeHead(404).end())
attach(server, rooms, { onJoin: (req, room) => req.headers.cookie?.includes('session=') ?? false })
server.listen(3000)
```

- **`onJoin(req, room)`** decides who may join. It reads the request's own auth (its cookies, its
  headers); a refused join closes the socket, and the client's status becomes `'denied'`.
- **`cap`** limits a room's size, in bytes of operations (default 5 MB). A write past it is
  refused.
- **Stores:** `memory()`, `file(dir)`, or `postgres(client)` (any client with `query(text,
  values)`, such as `pg`'s).
- **It never reads content.** It keeps an operation or not by its id, and counts bytes.
- **The inspector:** `qat-sync-server --room board --store file:./rooms` prints a room's version,
  size and clients, never its content.
- **Server rendering:** `withSync(handler, rooms)` wraps your server's handler. It seeds a page
  that read a room, and keeps that page out of shared caches.

The devtools' **Sync** tab lists the page's rooms: status, version, operations, pending writes,
and who else is here.

## Try it

`examples/sync` is a shared todo list: run `qat dev` and open it in two windows. Its Playwright
tests use two browser contexts, one of which goes offline and merges on reconnect.
