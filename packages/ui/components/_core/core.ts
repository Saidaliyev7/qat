// qat/ui's shared core (9b B2): what several components need — ids, a floating layer next to its
// anchor, roving focus with typeahead, focus return. Plain TypeScript: `.qx` and `.tsx` components
// import it alike, and `qat add` copies it with the first component that does.
import { onCleanup } from 'qat'

let n = 0
/** an id unique in the page, for aria-* references: `uid('menu')` → `menu-3` */
export const uid = (prefix: string) => `${prefix}-${++n}`

/**
 * Show `el` in the top layer (the Popover API: never clipped by an `overflow` ancestor) next to
 * `anchor` — `gap` px below it (above when there is no room below), centred above it (`side:
 * 'above'`, a tooltip; below when there is no room), to its right for a submenu (`side: 'right'`,
 * left when there is no room), or at a point (`at`, a context menu) — inside the
 * viewport, while the page scrolls or resizes. Returns the function that hides it again.
 */
export function float(el: HTMLElement, anchor: Element, o: { gap?: number; at?: { x: number; y: number }; side?: 'below' | 'above' | 'right' } = {}): () => void {
  const gap = o.gap ?? 8
  el.setAttribute('popover', 'manual')
  el.showPopover?.()
  const place = () => {
    const a = o.at ? { left: o.at.x, right: o.at.x, top: o.at.y, bottom: o.at.y, width: 0 } : anchor.getBoundingClientRect()
    const w = el.offsetWidth
    const h = el.offsetHeight
    let top: number
    let left: number
    if (o.side === 'right') {
      left = a.right + w + gap <= innerWidth ? a.right + gap : a.left - gap - w
      top = Math.min(a.top - 6, innerHeight - h - 8)
    } else if (o.side === 'above') {
      top = a.top - gap - h >= 0 ? a.top - gap - h : a.bottom + gap
      left = a.left + a.width / 2 - w / 2
    } else {
      top = a.bottom + gap + h <= innerHeight || a.top - gap - h < 0 ? a.bottom + gap : a.top - gap - h
      left = a.left
      el.style.minWidth = o.at ? '' : `${a.width}px`
    }
    el.style.position = 'fixed'
    el.style.margin = '0'
    el.style.top = `${Math.max(8, top)}px`
    el.style.left = `${Math.max(8, Math.min(left, innerWidth - w - 8))}px`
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
 * Typeahead: a function of a key press giving the first item after `from` whose label starts with
 * what was typed in the last 500 ms (null when none does, or the key is not a character).
 */
export function typeahead() {
  let typed = ''
  let at = 0
  return (key: string, labels: string[], from: number): number | null => {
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

/** remember what has focus now; the returned function puts it back (an overlay closing) */
export function keepFocus(): () => void {
  const was = document.activeElement as HTMLElement | null
  return () => was?.isConnected && was.focus()
}
