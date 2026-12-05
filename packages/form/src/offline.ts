// SPDX-License-Identifier: MIT
/**
 * `@qatjs/form/offline` (additions §6.2): a `form(schema, options)` that sends itself, and with
 * `offline: true` keeps a submission that failed for lack of network — or that the server could
 * not take, a 5xx answer — in IndexedDB, then replays the queue in order when the network returns
 * (at the next `online`, submission or page load). A separate entry: an app that does not import it
 * pays 0 B.
 *
 *   let f = form(schema, { action: '/api/messages', offline: true, onSubmitted, onFailed })
 *   <form novalidate on:submit={f.submit()}> … {if (f.queued)}<p>{f.queued} queued</p>{/if}
 *
 * The queue protocol is shared with the service worker `qatjs compress --pwa` writes (it replays on
 * Background Sync): database `qat-form` (version 1), object store `queue` (auto-increment `id`),
 * items `{ id, form, url, method, headers, body }`; Web Lock `qat-form` around a replay; results
 * and count changes on the BroadcastChannel `qat-form` as `{ form, status?, text?, body? }`.
 */
import { onCleanup, signal } from '@qatjs/core'
import { form as base, type Form, type Schema, type Values } from './index'

/** a queued submission (what goes to `fetch(url, item)` again) */
export interface Queued {
  id?: number
  /** the form's `name` */
  form: string
  url: string
  method: string
  headers: Record<string, string>
  /** the values, as JSON */
  body: string
}

/** where the queue is kept: IndexedDB by default (`idbQueue`); anything with these three methods */
export interface QueueAdapter {
  add(item: Queued): Promise<unknown>
  /** every item, oldest first */
  all(): Promise<Queued[]>
  delete(id: number): Promise<unknown>
}

/** a failed submission: the HTTP status (0: no network, without `offline`) and the server's message */
export interface SubmitError {
  status: number
  message: string
}

export interface OfflineOptions<S extends Schema> {
  initial?: Partial<Values<S>>
  /** where `submit()` sends the values, as JSON */
  action: string
  /** default 'POST' */
  method?: string
  headers?: Record<string, string>
  /** queue a submission that fails for lack of network, and replay it when the network returns */
  offline?: boolean
  /** the queue's name for this form (results are routed by it); default `${method} ${action}` */
  name?: string
  /** a 2xx response (also of a replayed submission): its JSON (or text) and the values sent */
  onSubmitted?: (result: any, values: Values<S>) => void
  /** any other response (also of a replay); a 409 also sets `error` to the server's message */
  onFailed?: (error: SubmitError, values: Values<S>) => void
  /** the queue's storage; default IndexedDB */
  queue?: QueueAdapter
}

export interface OfflineForm<S extends Schema> extends Form<S> {
  /** this form's submissions waiting for the network */
  readonly queued: number
  /** the server's message for a conflict (409); '' otherwise */
  readonly error: string
  /** an `on:submit` handler: validates, then sends the values to `action` (or runs `handler`) */
  submit(handler?: (values: Values<S>) => unknown): (event?: Event) => Promise<void>
}

const KEY = 'qat-form'
let open: Promise<IDBDatabase> | undefined
const req = <T>(r: IDBRequest<T>) => new Promise<T>((ok, ko) => ((r.onsuccess = () => ok(r.result)), (r.onerror = () => ko(r.error))))
const store = (mode: IDBTransactionMode) =>
  (open ??= req(Object.assign(indexedDB.open(KEY, 1), { onupgradeneeded: (e: any) => e.target.result.createObjectStore('queue', { keyPath: 'id', autoIncrement: true }) }))).then((d) => d.transaction('queue', mode).objectStore('queue'))

/** the IndexedDB queue (database `qat-form`, store `queue`) */
export const idbQueue: QueueAdapter = {
  add: (item) => store('readwrite').then((s) => req(s.add(item))),
  all: () => store('readonly').then((s) => req(s.getAll())),
  delete: (id) => store('readwrite').then((s) => req(s.delete(id))),
}

type Message = { form: string; status?: number; text?: string; body?: string }
/** the forms in this page, by name */
const forms = new Map<string, Set<(m: Message) => void>>()
const dispatch = (m: Message) => forms.get(m.form)?.forEach((h) => h(m))
let channel: BroadcastChannel | undefined
const post = (m: Message) => (dispatch(m), channel?.postMessage(m))

/**
 * Send the queue, oldest first, under the `qat-form` lock (one replayer at a time: tabs and the
 * service worker). Stops at the first network failure or 5xx answer, so the order is kept.
 */
// (one at a time in this page too: where there are no Web Locks two replays read the same queue
// and each sent what it found — and a submission that joins the queue asks for one, D366)
let turn: Promise<unknown> = Promise.resolve()
const replay = (q: QueueAdapter) =>
  (turn = turn.then(() => ((navigator as any).locks?.request ? (navigator as any).locks.request(KEY, () => drain(q)) : drain(q))).catch(() => {}))
const drain = async (q: QueueAdapter) => {
  for (const item of await q.all()) {
    let res: Response
    try {
      res = await fetch(item.url, item)
    } catch {
      return
    }
    // (a server that cannot answer now — 5xx — is no answer: the item stays and the replay stops,
    // as without network. It was taken out and reported failed, and what was typed offline was
    // gone with a restart of the server, D374)
    if (res.status > 499) return
    await q.delete(item.id!)
    post({ form: item.form, status: res.status, text: await res.text(), body: item.body })
  }
}

/**
 * `form(schema, options)` of `@qatjs/form` that sends itself to `action`; with `offline: true` a
 * submission without network is queued (IndexedDB) and replayed in order when it returns.
 */
export function form<S extends Schema>(schema: S, options: OfflineOptions<S>): OfflineForm<S> {
  const { action, method = 'POST', headers, offline, onSubmitted, onFailed, queue: q = idbQueue } = options
  const name = options.name ?? method + ' ' + action
  const f = base(schema, options) as any
  const queued = signal(0)
  const error = signal('')
  const count = () => q.all().then((a) => queued.set(a.filter((i) => i.form === name).length))
  const result = (status: number, text: string, values: any) => {
    let data: any = text
    try {
      data = JSON.parse(text)
    } catch {
      /* text */
    }
    if (status < 300) return error.set(''), onSubmitted?.(data, values)
    const message = data?.message ?? (text || String(status))
    if (status === 409) error.set(message)
    onFailed?.({ status, message }, values)
  }
  const send = async (values: any) => {
    error.set('')
    const item: Queued = { form: name, url: action, method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(values) }
    let res: Response | undefined
    // (submissions of this form still queued go first: this one joins them. It was sent at once
    // whenever the network was there — past the ones waiting, for as long as their replay took —
    // and the server was left as the older of two changes had it, D366)
    const behind = offline && (await q.all()).some((i) => i.form === name)
    if (!behind && (!offline || navigator.onLine))
      try {
        res = await fetch(action, item)
      } catch (x) {
        if (!offline) return onFailed?.({ status: 0, message: String(x) }, values)
      }
    // (an offline form keeps what a server that is down — 5xx — did not take: it is queued)
    if (res && !(offline && res.status > 499)) return result(res.status, await res.text(), values)
    await q.add(item)
    post({ form: name })
    if (behind && navigator.onLine) return void replay(q)
    // Background Sync through the `--pwa` service worker, where there is one; `online` otherwise
    navigator.serviceWorker?.controller && navigator.serviceWorker.ready.then((r: any) => r.sync?.register(KEY)).catch(() => {})
  }
  if (offline) {
    channel ??= typeof BroadcastChannel == 'function' ? Object.assign(new BroadcastChannel(KEY), { onmessage: (e: MessageEvent) => dispatch(e.data) }) : undefined
    const mine = (m: Message) => (count(), m.status && result(m.status, m.text!, JSON.parse(m.body!)))
    const set = forms.get(name) ?? forms.set(name, new Set()).get(name)!
    const again = () => replay(q)
    set.add(mine)
    addEventListener('online', again)
    onCleanup(() => (set.delete(mine), removeEventListener('online', again)))
    count()
    navigator.onLine && again()
  }
  return Object.defineProperties(f, {
    queued: { get: queued },
    error: { get: error },
    submit: { value: ((sub) => (handler?: any) => sub(handler ?? send))(f.submit) },
  })
}
