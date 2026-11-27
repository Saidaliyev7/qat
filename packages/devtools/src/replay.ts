// SPDX-License-Identifier: MIT
/**
 * `@qatjs/devtools/replay` (Phase 8 §6.3): play a `sequence` v1 document in the page — the start
 * state restored, then each step at its recorded time — and stop at the first error that reaches
 * onError. `qatjs replay bug.json` runs it in the browser, `qatjs repro` in happy-dom.
 *
 *   const r = await replay(bug.sequence)        // { done, paused?: { step, error } }
 */
import { type Sequence, type Snapshot, type Step, current, errorCount, onErrorEntry, restore, routerOf } from './index'

export interface ReplayOptions {
  /** 'recorded' (default): each step at its recorded offset (at most `maxWait` ms apart); 'fast': as soon as the previous one settles */
  timing?: 'recorded' | 'fast'
  /** the longest wait between two steps (default 5 s) */
  maxWait?: number
  /** called before each step */
  onStep?: (step: Step, index: number) => void
  /** go on after an error (default: stop at the first one) */
  continueOnError?: boolean
  /** skip restoring `sequence.start` (it was restored already) */
  noRestore?: boolean
}

export interface ReplayResult {
  /** the steps performed */
  done: number
  /** the first error that reached onError, and the step it happened in */
  paused?: { step: number; error: string }
  /** a step whose target never appeared */
  missing?: { step: number; target: string }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const G: any = globalThis

/** the element a step targets, once it is in the document (navigation renders it later) */
async function find(selector: string, ms = 3000): Promise<Element | null> {
  for (const end = Date.now() + ms; ; ) {
    let el: Element | null = null
    try {
      el = document.querySelector(selector)
    } catch {
      return null
    }
    if (el) return el
    if (Date.now() > end) return null
    await sleep(15)
  }
}

/** perform one step's event as the user did */
async function perform(step: Step): Promise<boolean> {
  if (step.kind === 'navigate') {
    const router = routerOf()
    if (step.url && router) await router.navigate(step.url)
    else if (step.url) history.pushState({}, '', step.url), dispatchEvent(new PopStateEvent('popstate'))
    return true
  }
  if (step.kind !== 'event' || !step.target) return true
  const el: any = await find(step.target)
  if (!el) return false
  const type = step.event ?? 'click'
  if (type === 'input' || type === 'change') {
    if (el.type === 'checkbox' || el.type === 'radio') el.checked = !!step.value
    else if ('value' in el && step.value !== undefined) el.value = String(step.value)
    el.dispatchEvent(new Event(type, { bubbles: true }))
  } else if (type === 'click') el.click ? el.click() : el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
  else if (type === 'dblclick') el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }))
  else if (type === 'submit') el.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  else if (type.startsWith('key')) el.dispatchEvent(new KeyboardEvent(type, { key: step.key ?? '', bubbles: true, cancelable: true }))
  else el.dispatchEvent(new Event(type, { bubbles: true, cancelable: true }))
  return true
}

/** resumes a paused `qatjs replay` in the browser (`__qat_devtools.resume()`) */
let resumeFn: (() => void) | null = null
export const resume = () => resumeFn?.()

/**
 * Restore `seq.start`, then perform its steps with their timing. Stops at the first error that
 * reaches onError (or an uncaught one): `paused` says where.
 */
export async function replay(seq: Sequence, o: ReplayOptions = {}): Promise<ReplayResult> {
  const { timing = 'recorded', maxWait = 5000 } = o
  let error: string | null = null
  const off = onErrorEntry((e) => (error ??= e.message))
  try {
    if (seq.start && !o.noRestore) await restore(seq.start as Snapshot)
    let last = 0
    // (the errors there were before the replay: any after is one of its steps')
    const before = errorCount()
    const failed = () => error !== null && errorCount() > before && !o.continueOnError
    for (let i = 0; i < seq.steps.length; i++) {
      const step = seq.steps[i]
      const wait = timing === 'fast' ? 0 : Math.min(maxWait, Math.max(0, step.at - last))
      last = step.at
      await sleep(wait)
      // (an error the step before caused later — after a timer, an await, a load — is that step's,
      // and the replay stops there: it was looked for only as a step ended, so the steps went on
      // and the last one was said to have done it, D351)
      if (i && failed()) return { done: i, paused: { step: i - 1, error: error! } }
      o.onStep?.(step, i)
      if (!(await perform(step))) return { done: i, missing: { step: i, target: step.target ?? '' } }
      // (what the step started: its microtasks and a frame)
      await sleep(timing === 'fast' ? 20 : 0)
      if (failed()) return { done: i + 1, paused: { step: i, error: error! } }
    }
    // the last step's consequences (a load, a navigation)
    await sleep(timing === 'fast' ? 50 : 300)
    return error && !o.continueOnError ? { done: seq.steps.length, paused: { step: seq.steps.length - 1, error } } : { done: seq.steps.length }
  } finally {
    off()
  }
}

/**
 * `qatjs replay` in the browser: the replay with a status line, paused on the first error until
 * `__qat_devtools.resume()` (or the button) continues it.
 */
export async function replayInPage(seq: Sequence): Promise<ReplayResult> {
  const bar = document.createElement('qat-replay')
  bar.setAttribute('style', 'position:fixed;top:8px;right:8px;z-index:2147483647;background:#1e1e1e;color:#eee;padding:6px 10px;font:12px ui-monospace,monospace;border-radius:4px')
  document.body.append(bar)
  const say = (t: string) => (bar.textContent = t)
  let r: ReplayResult = { done: 0 }
  let from = 0
  /** where the replay that gave `r` began */
  let began = 0
  for (;;) {
    began = from
    r = await replay({ ...seq, steps: seq.steps.slice(from), start: from ? null : seq.start }, { onStep: (s, i) => say(`qatjs replay: step ${from + i + 1}/${seq.steps.length} — ${s.event ?? s.kind} ${s.target ?? s.url ?? ''}`) })
    if (!r.paused) break
    const at = from + r.paused.step
    say(`qatjs replay: paused at step ${at + 1} on an error: ${r.paused.error} — __qat_devtools.resume()`)
    const button = document.createElement('button')
    button.textContent = 'resume'
    button.style.marginLeft = '8px'
    bar.append(button)
    await new Promise<void>((done) => ((resumeFn = done), (button.onclick = () => done())))
    resumeFn = null
    from = at + 1
    if (from >= seq.steps.length) break
  }
  // (the replay after a resume counts from where it resumed: its steps by their place in the sequence)
  r = { done: began + r.done, ...(r.paused ? { paused: { ...r.paused, step: began + r.paused.step } } : {}), ...(r.missing ? { missing: { ...r.missing, step: began + r.missing.step } } : {}) }
  say(r.missing ? `qatjs replay: stopped, step ${r.missing.step + 1}'s target is not on the page (${r.missing.target})` : `qatjs replay: done (${seq.steps.length} steps)`)
  return r
}

if (G.__qat_devtools) Object.assign(G.__qat_devtools, { replay, resume, replayInPage, values: current })
