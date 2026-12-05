// @vitest-environment happy-dom
// @qatjs/form/offline: sends itself as JSON; without network (offline: true) the submission is queued
// and replayed in order on `online`; results go to onSubmitted/onFailed; a 409 is the form error.
// (IndexedDB is the browser's: here a memory adapter; the shop's e2e runs the real one.)
import { root } from '@qatjs/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { form, type QueueAdapter, type Queued } from '../src/offline'

const memory = (): QueueAdapter & { items: Queued[] } => {
  let id = 0
  const items: Queued[] = []
  return {
    items,
    add: async (item) => void items.push({ ...item, id: ++id }),
    all: async () => items.map((i) => ({ ...i })),
    delete: async (n) => void items.splice(items.findIndex((i) => i.id === n), 1),
  }
}
const input = (name: string) => {
  document.body.insertAdjacentHTML('beforeend', `<input name="${name}">`)
  return document.body.lastElementChild as HTMLInputElement
}
const type = (el: HTMLInputElement, v: string) => ((el.value = v), el.dispatchEvent(new Event('input')))
const tick = () => new Promise((r) => setTimeout(r, 0))
let online = true
let sent: { url: string; method: string; body: any }[] = []
let reply: (body: any) => Response | Promise<Response>

beforeEach(() => {
  online = true
  sent = []
  reply = () => new Response(JSON.stringify({ id: sent.length }), { status: 201 })
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online)
  vi.stubGlobal('fetch', async (url: string, init: any) => {
    if (!online) throw new TypeError('Failed to fetch')
    sent.push({ url, method: init.method, body: JSON.parse(init.body) })
    return reply(JSON.parse(init.body))
  })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

const setup = (options: Record<string, unknown> = {}) => {
  const queue = memory()
  const submitted: unknown[] = []
  const failed: unknown[] = []
  let f!: ReturnType<typeof form<{ msg: { required: true } }>>
  const el = input('msg')
  root(() => {
    f = form({ msg: { required: true } }, { action: '/api/messages', queue, onSubmitted: (r, v) => submitted.push([r, v.msg]), onFailed: (e, v) => failed.push([e, v.msg]), ...options })
    f.field('msg')(el)
  })
  const submit = async (msg: string) => (type(el, msg), await f.submit()(), await tick())
  return { f, queue, submitted, failed, submit }
}

describe('@qatjs/form/offline', () => {
  it('submit() validates, then POSTs the values as JSON to action; a 2xx goes to onSubmitted', async () => {
    const { f, submitted, submit } = setup()
    await f.submit()()
    expect(sent).toEqual([]) // invalid: nothing sent
    await submit('hi')
    expect(sent).toEqual([{ url: '/api/messages', method: 'POST', body: { msg: 'hi' } }])
    expect(submitted).toEqual([[{ id: 1 }, 'hi']])
    expect(f.submitting).toBe(false)
  })

  it('offline: queued (the count is reactive), then replayed in order on `online`, results to onSubmitted', async () => {
    const { f, queue, submitted, submit } = setup({ offline: true })
    online = false
    await submit('first')
    await submit('second')
    expect(f.queued).toBe(2)
    expect(queue.items.map((i) => JSON.parse(i.body).msg)).toEqual(['first', 'second'])
    expect(sent).toEqual([])
    online = true
    dispatchEvent(new Event('online'))
    await vi.waitFor(() => expect(f.queued).toBe(0))
    expect(sent.map((s) => s.body.msg)).toEqual(['first', 'second'])
    expect(submitted).toEqual([[{ id: 1 }, 'first'], [{ id: 2 }, 'second']])
  })

  it('a network failure during submit (onLine true) queues too; a failure during replay keeps the order', async () => {
    const { f, queue, submit } = setup({ offline: true })
    const real = fetch
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch')
    })
    await submit('a')
    await submit('b')
    expect(f.queued).toBe(2)
    dispatchEvent(new Event('online')) // still failing: nothing sent, nothing lost
    await tick()
    expect(queue.items.length).toBe(2)
    vi.stubGlobal('fetch', real)
    dispatchEvent(new Event('online'))
    await vi.waitFor(() => expect(f.queued).toBe(0))
    expect(sent.map((s) => s.body.msg)).toEqual(['a', 'b'])
  })

  it('a 409 sets error to the server’s message and calls onFailed; the next submit clears it', async () => {
    const { f, failed, submit } = setup({ offline: true })
    reply = () => new Response(JSON.stringify({ message: 'Already sent' }), { status: 409 })
    online = false
    await submit('dup')
    online = true
    dispatchEvent(new Event('online'))
    await vi.waitFor(() => expect(f.error).toBe('Already sent'))
    expect(failed).toEqual([[{ status: 409, message: 'Already sent' }, 'dup']])
    reply = () => new Response('ok', { status: 200 })
    await submit('again')
    expect(f.error).toBe('')
  })

  it('offline: a 5xx answer is no answer — the submission is queued, and a replay that meets one keeps it and stops (D374)', async () => {
    const { f, queue, submitted, failed, submit } = setup({ offline: true, action: '/api/down' })
    reply = () => new Response('Service Unavailable', { status: 503 })
    await submit('a')
    expect([f.queued, failed, submitted]).toEqual([1, [], []])
    reply = () => new Response('Internal Server Error', { status: 500 })
    dispatchEvent(new Event('online')) // the server still down: sent again, kept
    await tick()
    await tick()
    expect(queue.items.map((i) => JSON.parse(i.body).msg)).toEqual(['a'])
    expect(failed).toEqual([])
    reply = () => new Response(JSON.stringify({ id: 9 }), { status: 200 })
    await submit('b') // (goes after the one waiting: both sent, in order)
    await vi.waitFor(() => expect(f.queued).toBe(0))
    expect(submitted).toEqual([[{ id: 9 }, 'a'], [{ id: 9 }, 'b']])
  })

  it('other errors go to onFailed only (text bodies too); without offline, no network is onFailed with status 0', async () => {
    const { f, failed, submit } = setup()
    reply = () => new Response('Server down', { status: 503 })
    await submit('x')
    expect(failed).toEqual([[{ status: 503, message: 'Server down' }, 'x']])
    expect(f.error).toBe('')
    online = false
    await submit('y')
    expect(failed[1]).toEqual([{ status: 0, message: 'TypeError: Failed to fetch' }, 'y'])
    expect(f.queued).toBe(0)
  })

  it('submit(handler) is the plain form’s submit; method, headers and name are options', async () => {
    const { f, submit } = setup({ method: 'PUT', headers: { authorization: 'Bearer t' } })
    const seen: unknown[] = []
    vi.stubGlobal('fetch', async (url: string, init: any) => (seen.push([url, init.method, init.headers]), new Response('{}')))
    await submit('z')
    expect(seen).toEqual([['/api/messages', 'PUT', { 'content-type': 'application/json', authorization: 'Bearer t' }]])
    const handler = vi.fn()
    await f.submit(handler)()
    expect(handler).toHaveBeenCalledWith({ msg: 'z' })
  })

  it('queued submissions of another form are not counted; a form created later counts what is queued', async () => {
    const a = setup({ offline: true, name: 'a' })
    online = false
    await a.submit('one')
    const b = form({ msg: {} }, { action: '/api/messages', offline: true, name: 'b', queue: a.queue })
    const c = form({ msg: {} }, { action: '/api/messages', offline: true, name: 'a', queue: a.queue })
    await tick()
    expect([a.f.queued, b.queued, c.queued]).toEqual([1, 0, 1])
  })

  it('a submission made while others of the form are still queued goes after them (D366)', async () => {
    const queue = memory()
    // (a queue that takes a moment to read, as IndexedDB does)
    const all = queue.all.bind(queue)
    queue.all = async () => (await new Promise((r) => setTimeout(r, 5)), all())
    const { f, submit } = setup({ offline: true, queue, action: '/api/ordered' })
    online = false
    await submit('first')
    online = true
    dispatchEvent(new Event('online'))
    // (at once, as the network returns: it was sent ahead of the one that waited)
    await submit('second')
    await vi.waitFor(() => expect(f.queued).toBe(0))
    // (its own address: forms of the tests above are still in the page, and replay theirs too)
    const mine = () => sent.filter((s) => s.url == '/api/ordered').map((s) => s.body.msg)
    await vi.waitFor(() => expect(mine().length).toBe(2))
    expect(mine()).toEqual(['first', 'second'])
  })
})
