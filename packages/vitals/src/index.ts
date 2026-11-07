// SPDX-License-Identifier: MIT
/**
 * `@qatjs/vitals` (additions §6.2): LCP, INP, CLS and TTFB from the field, per route pattern, sent to
 * the app's own endpoint. Nothing runs until the app calls `vitals()`.
 *
 *   import routes from './routes.js'
 *   vitals({ endpoint: '/vitals', router: routes })
 *
 * One beacon per route visit, `{ $schema, version: 1, route: '/products/:id', TTFB, LCP, CLS, INP }` with the
 * metrics that visit measured: the previous route's when the route pattern changes, the current
 * one's when the page is hidden (what follows a return to the page is a new entry). Nothing else is
 * sent: no ids, no URLs.
 */
import { watch } from '@qatjs/core'

/** what `vitals()` measures: milliseconds, except CLS (a unitless score) */
export type Metric = 'TTFB' | 'LCP' | 'CLS' | 'INP'
/** a beacon's body (JSON, sent as text/plain): one route visit; the data source of `qatjs budget` */
export type VitalsPayload = { $schema: 'https://qat.dev/schema/vitals/v1.json'; version: 1; route: string } & Partial<Record<Metric, number>>
export interface VitalsOptions {
  /** where the beacons go: a relative path (`'/vitals'`) or a URL on the page's own origin */
  endpoint: string
  /**
   * the app's router (the default export of routes.js): visits are keyed by its matched pattern.
   * Without one, the route is `location.pathname` at setup with numeric and UUID segments as `:id`.
   */
  router?: { route: () => { path: string } }
}

/**
 * Measure TTFB, LCP, CLS and INP per route visit and send them to `endpoint`, which must be on the
 * page's origin (anything else throws here).
 * @example vitals({ endpoint: '/vitals', router: routes })
 */
export function vitals({ endpoint, router }: VitalsOptions): void {
  if (new URL(endpoint, location as any).origin != location.origin) throw Error('@qatjs/vitals: the endpoint must be same-origin: ' + endpoint)
  let visit = {} as VitalsPayload
  /** send the current visit (if it measured anything) and start one for `route` */
  const next = (route: string) => {
    Object.keys(visit)[3] && navigator.sendBeacon(endpoint, JSON.stringify(visit))
    visit = { $schema: 'https://qat.dev/schema/vitals/v1.json', version: 1, route }
  }
  next(router ? router.route().path : location.pathname.replace(/\/(\d+|[\da-f-]{36})(?![^/])/gi, '/:id'))
  // one observer for the five entry types, told apart by their fields: TTFB is the navigation's
  // responseStart; LCP the last candidate's startTime; CLS the sum of the visit's shifts not caused
  // by input; INP the slowest interaction (`first-input` reports one faster than the threshold)
  const o = new PerformanceObserver((list) =>
    list.getEntries().forEach((e: any) =>
      e.responseStart
        ? (visit.TTFB = e.responseStart)
        : e.size
          ? (visit.LCP = e.startTime)
          : e.value
            ? e.hadRecentInput || (visit.CLS = (visit.CLS || 0) + e.value)
            : e.interactionId && (visit.INP = Math.max(visit.INP || 0, e.duration)),
    ),
  )
  for (const type of ['navigation', 'largest-contentful-paint', 'layout-shift', 'event', 'first-input']) o.observe({ type, buffered: true, durationThreshold: 16 } as PerformanceObserverInit)
  addEventListener('visibilitychange', () => document.hidden && next(visit.route))
  // (the router's pattern is '' until its first render: what was measured before belongs to that route)
  router && watch(() => router.route().path, (now, before) => (before ? next(now) : (visit.route = now)))
}
