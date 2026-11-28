// qat/ui's shared core (9b B2): what several components need — ids, a floating layer next to its
// anchor, roving focus with typeahead, focus return. Plain TypeScript: `.qx` and `.tsx` components
// import it alike, and `qatjs add` copies it with the first component that does.
import { onCleanup } from '@qatjs/core'

let n = 0
/** an id unique in the page, for aria-* references: `uid('menu')` → `menu-3` */
export const uid = (prefix: string) => `${prefix}-${++n}`

/**
 * the page's language: `l`, else <html lang>, else the browser's; 'en' on a server (it has neither).
 * Always a name Intl takes (D356): `en_US` is `en-US`, and one that is no locale is 'en' — Intl
 * throws a RangeError for it, and the component it was given to was not rendered.
 */
export const pageLang = (l?: string) => {
  const name = String(l || (globalThis.document ? document.documentElement.lang || navigator.language : 'en')).replace(/_/g, '-')
  try {
    return Intl.getCanonicalLocales(name)[0] ?? 'en'
  } catch {
    return 'en'
  }
}

/**
 * How many of something to draw, from a prop: whole, 0 to `max`. NaN is none and Infinity is `max`
 * (D356: a count that came of a division by zero asked for an array no engine makes).
 */
export const count = (n: unknown, max = 1000) => Math.min(Math.max(Math.floor(Number(n)) || 0, 0), max)

/** a number a bar or a ring can show: finite, else undefined (D356: 0 of 0 done is NaN, and was shown as "NaN %") */
export const finite = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? n : undefined)

/**
 * qat/ui's own words in the page's language (9c B1): the registry's (`@qatjs/ui/intl-<lang>`), else
 * the English written at the call, with its `{name}` holes filled from `vars`.
 * @example say('close', 'Close') // 'Bağla' on an az page (the toolchain imports @qatjs/ui/intl-az)
 */
export function say(key: string, en: string, vars?: Record<string, string | number | undefined>): string {
  const w: string = (globalThis as any).__qat_intl?.[pageLang().split('-')[0]]?.words?.[key] ?? en
  return vars ? w.replace(/\{(\w+)\}/g, (_, k) => String(vars[k])) : w
}

/**
 * Show `el` in the top layer (the Popover API: never clipped by an `overflow` ancestor) next to
 * `anchor` — `gap` px below it (above when there is no room below), centred above it (`side:
 * 'above'`, a tooltip; below when there is no room), to its right for a submenu (`side: 'right'`,
 * left when there is no room), or at a point (`at`, a context menu) — inside the
 * viewport, while the page scrolls or resizes. Returns the function that hides it again.
 */
export function float(el: HTMLElement, anchor: Element, o: { gap?: number; at?: { x: number; y: number }; side?: 'below' | 'above' | 'right' } = {}): () => void {
  const gap = o.gap ?? 8
  const s = el.style
  el.setAttribute('popover', 'manual')
  el.showPopover?.()
  const place = () => {
    const a = o.at ? new DOMRect(o.at.x, o.at.y) : anchor.getBoundingClientRect()
    const w = el.offsetWidth
    const h = el.offsetHeight
    const below = a.bottom + gap
    const above = a.top - gap - h
    const [top, left] =
      o.side === 'right'
        ? [Math.max(8, Math.min(a.top - 6, innerHeight - h - 8)), a.right + gap + w <= innerWidth ? a.right + gap : a.left - gap - w]
        : o.side === 'above'
          ? [above >= 0 ? above : below, a.left + (a.width - w) / 2]
          : [below + h <= innerHeight || above < 0 ? below : above, a.left]
    if (!o.at && o.side !== 'above') s.minWidth = `${a.width}px`
    s.position = 'fixed'
    s.margin = '0'
    // (not held inside the viewport: when the page scrolls its anchor away, it goes with it)
    s.top = `${top}px`
    s.left = `${Math.max(8, Math.min(left, innerWidth - w - 8))}px`
  }
  place()
  addEventListener('scroll', place, true)
  addEventListener('resize', place)
  const hide = () => {
    removeEventListener('scroll', place, true)
    removeEventListener('resize', place)
    el.isConnected && el.hidePopover?.()
  }
  onCleanup(hide)
  return hide
}

/**
 * The next index for a key in a list of `count` items (`skip(i)` true for a disabled one): ↑/↓ or
 * ←/→ (by `axis`) step and wrap, Home/End jump; null for any other key.
 */
export function step(key: string, i: number, count: number, skip: (i: number) => boolean, axis: 'x' | 'y' = 'y'): number | null {
  const back = axis === 'y' ? 'ArrowUp' : 'ArrowLeft'
  const fwd = axis === 'y' ? 'ArrowDown' : 'ArrowRight'
  const by = key === fwd ? 1 : key === back ? -1 : key === 'Home' ? 'first' : key === 'End' ? 'last' : null
  if (by === null || !count) return null
  let at = by === 'first' ? -1 : by === 'last' ? count : i
  const d = by === 'first' ? 1 : by === 'last' ? -1 : by
  for (let k = 0; k < count; k++) {
    at = (at + d + count) % count
    if (!skip(at)) return at
  }
  return i
}

/**
 * Typeahead: a function of a key press (the event, or its key) giving the first item after `from` whose label starts with
 * what was typed in the last 500 ms (null when none does, or the key is not a character).
 */
export function typeahead() {
  let typed = ''
  let at = 0
  return (press: string | KeyboardEvent, labels: string[], from: number): number | null => {
    // (a shortcut is not typing: with Ctrl+R taken as an "r" the page did not reload while a list had the focus)
    if (typeof press !== 'string' && (press.ctrlKey || press.metaKey || press.altKey)) return null
    const key = typeof press === 'string' ? press : press.key
    if (key.length !== 1 || key === ' ') return null
    const now = Date.now()
    typed = (now - at > 500 ? '' : typed) + key.toLowerCase()
    at = now
    for (let k = typed.length > 1 ? 0 : 1; k <= labels.length; k++) {
      const i = (from + k) % labels.length
      if (labels[i]?.toLowerCase().startsWith(typed)) return i
    }
    return null
  }
}

/** a Tab inside `root` wraps around its focusable elements (a dialog's focus trap): Tab past the last goes to the first, Shift+Tab before the first to the last */
export function trapTab(e: KeyboardEvent, root: Element) {
  if (e.key !== 'Tab') return
  const all = [...root.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, [tabindex]')].filter((el) => !el.matches(':disabled, [tabindex="-1"]') && el.getClientRects().length)
  const edge = e.shiftKey ? all[0] : all[all.length - 1]
  if (!edge || document.activeElement === edge) e.preventDefault(), all[e.shiftKey ? all.length - 1 : 0]?.focus()
}

/** remember what has focus now; the returned function puts it back (an overlay closing) */
export function keepFocus(): () => void {
  const was = document.activeElement as HTMLElement | null
  return () => was?.isConnected && was.focus()
}

/**
 * A list a component draws, from a prop (D356, D357): the list when it is one, without the entries
 * that are nothing — `[first, admin && settings]` holds a `false`, a `find()` that missed an
 * `undefined` — and no list when it is not there yet (a load's). The same array when it has no
 * such entry: nothing is copied.
 */
export const listOf = <T,>(list: readonly T[] | null | undefined): T[] => {
  const hole = (x: unknown) => x == null || x === false
  return Array.isArray(list) ? (list.some(hole) ? list.filter((x) => !hole(x)) : (list as T[])) : []
}
