// The tasks' API (both frameworks' dev servers proxy /api to it): JSON resources, a slow one, a
// failing-then-working one, pagination and search. State is per server, reset on start.
import { existsSync, readdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

// more endpoints, one file per task family: api/routes/*.mjs export `handle(req, url, body, send, store)`
// (returns true when it answered; `store` is an object kept per server, reset by /api/reset)
const extra = await Promise.all((existsSync(join(import.meta.dirname, 'routes')) ? readdirSync(join(import.meta.dirname, 'routes')) : []).filter((f) => f.endsWith('.mjs')).sort().map((f) => import(join(import.meta.dirname, 'routes', f))))

const todos = () => [
  { id: 1, title: 'Buy milk', done: false },
  { id: 2, title: 'Walk the dog', done: true },
  { id: 3, title: 'Write tests', done: false },
]
const users = [
  { id: 1, name: 'Ada Lovelace', email: 'ada@example.com', role: 'admin' },
  { id: 2, name: 'Grace Hopper', email: 'grace@example.com', role: 'editor' },
  { id: 3, name: 'Alan Turing', email: 'alan@example.com', role: 'viewer' },
  { id: 4, name: 'Katherine Johnson', email: 'katherine@example.com', role: 'editor' },
]
const products = Array.from({ length: 23 }, (_, i) => ({ id: i + 1, name: `Product ${i + 1}`, price: 5 + ((i * 7) % 40), category: ['tools', 'books', 'garden'][i % 3] }))

export function startAPI(port = 0) {
  let state = { todos: todos(), nextId: 4, flaky: 0, comments: [{ id: 1, text: 'First!' }] }
  let store = {}
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x')
    const body = await new Promise((ok) => {
      let s = ''
      req.on('data', (d) => (s += d))
      req.on('end', () => ok(s ? JSON.parse(s) : null))
    })
    const send = (status, data, delay = 0) => setTimeout(() => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data)), delay)
    const p = url.pathname
    if (p === '/api/reset') return (state = { todos: todos(), nextId: 4, flaky: 0, comments: [{ id: 1, text: 'First!' }] }), (store = {}), send(200, { ok: true })
    for (const m of extra) if (await m.handle(req, url, body, send, store)) return
    if (p === '/api/todos' && req.method === 'GET') return send(200, state.todos)
    if (p === '/api/todos' && req.method === 'POST') {
      const t = { id: state.nextId++, title: String(body?.title ?? ''), done: false }
      state.todos.push(t)
      return send(201, t)
    }
    const todo = /^\/api\/todos\/(\d+)$/.exec(p)
    if (todo) {
      const i = state.todos.findIndex((t) => t.id === Number(todo[1]))
      if (i < 0) return send(404, { error: 'not found' })
      if (req.method === 'DELETE') return state.todos.splice(i, 1), send(200, { ok: true })
      if (req.method === 'PATCH') return Object.assign(state.todos[i], body), send(200, state.todos[i])
      return send(200, state.todos[i])
    }
    if (p === '/api/users') return send(200, users)
    const user = /^\/api\/users\/(\d+)$/.exec(p)
    if (user) {
      const u = users.find((x) => x.id === Number(user[1]))
      return u ? send(200, u) : send(404, { error: 'not found' })
    }
    if (p === '/api/products') {
      const page = Number(url.searchParams.get('page') ?? 1)
      const size = Number(url.searchParams.get('size') ?? 10)
      const q = (url.searchParams.get('q') ?? '').toLowerCase()
      const all = products.filter((x) => x.name.toLowerCase().includes(q))
      return send(200, { items: all.slice((page - 1) * size, page * size), total: all.length, page, pages: Math.max(1, Math.ceil(all.length / size)) })
    }
    if (p === '/api/search') {
      const q = (url.searchParams.get('q') ?? '').toLowerCase()
      return send(200, users.filter((u) => u.name.toLowerCase().includes(q)), 150)
    }
    if (p === '/api/slow') return send(200, { message: 'finally' }, 800)
    if (p === '/api/flaky') return ++state.flaky % 2 === 1 ? send(500, { error: 'temporary failure' }) : send(200, { message: 'ok on retry' })
    if (p === '/api/fail') return send(500, { error: 'server error' })
    if (p === '/api/comments' && req.method === 'GET') return send(200, state.comments)
    if (p === '/api/comments' && req.method === 'POST') {
      if (String(body?.text ?? '').includes('fail')) return send(500, { error: 'rejected' }, 300)
      const c = { id: state.comments.length + 1, text: String(body?.text ?? '') }
      state.comments.push(c)
      return send(201, c, 300)
    }
    send(404, { error: 'no such endpoint' })
  })
  return new Promise((ok) => server.listen(port, () => ok({ port: server.address().port, close: () => new Promise((r) => server.close(r)) })))
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) startAPI(Number(process.argv[2] ?? 4900)).then((s) => console.log(`api on http://localhost:${s.port}`))
