import { onMount } from './reactive'

export interface TransitionConfig {
  keyframes: Keyframe[]
  duration?: number
  easing?: string
  delay?: number
}
export type TransitionFn<P = any> = (el: Element, params: P) => TransitionConfig

/**
 * Animate `el` in when it is inserted and out before a block removes it (removal waits for the
 * animation). Applies to the top-level nodes of a block branch or list row. Uses the Web
 * Animations API; without it, insertion and removal are immediate.
 * Compiled from `transition:fade` / `transition:slide={{ duration: 300 }}`.
 * @example transition(div, fade, { duration: 150 })
 */
export function transition<P>(el: Element, fn: TransitionFn<P>, params?: P): void {
  const run = (reverse: boolean, done?: () => void) => {
    if (!el.animate) return done && done()
    const c = fn(el, params || ({} as P))
    const a = el.animate(c.keyframes, {
      duration: c.duration ?? 200,
      easing: c.easing,
      delay: c.delay,
      direction: reverse ? 'reverse' : 'normal',
      fill: reverse ? 'forwards' : 'none',
    })
    if (done) a.onfinish = a.oncancel = done
  }
  onMount(() => run(false))
  ;(el as any).$$leave = (done: () => void) => run(true, done)
}

/**
 * Fade opacity from 0.
 * @example transition(el, fade)
 */
export const fade: TransitionFn<{ duration?: number; delay?: number; easing?: string }> = (_, p) => ({
  keyframes: [{ opacity: 0 }, { opacity: 1 }],
  ...p,
})

/**
 * Slide height (and vertical padding) from 0.
 * @example transition(el, slide, { duration: 300 })
 */
export const slide: TransitionFn<{ duration?: number; delay?: number; easing?: string }> = (el, p) => {
  const s = getComputedStyle(el)
  return {
    keyframes: [
      { height: 0, paddingTop: 0, paddingBottom: 0, overflow: 'hidden' },
      { height: (el as HTMLElement).offsetHeight + 'px', paddingTop: s.paddingTop, paddingBottom: s.paddingBottom, overflow: 'hidden' },
    ],
    ...p,
  }
}
