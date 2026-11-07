// SPDX-License-Identifier: MIT
// Build-time unit flags (core trimming, ../units.json). The package builds (`dist/`, `dist/min/`)
// and Vitest define every flag at its full value (`true`; `__QAT_EVENTS__` ''): the full core.
// `dist/units/` leaves them free, and `qatjs compress` defines them from what the app uses.
// (Types only: imported with `import type`, so nothing of it reaches the build.)

declare global {
  /** SVG templates (`template(html, true)`) */
  const __QAT_SVG__: boolean
  /** `attr()`: the renderer's setAttribute */
  const __QAT_ATTR__: boolean
  /** `prop()`: the renderer's setProperty */
  const __QAT_PROP__: boolean
  /** `toggleClass()`: the renderer's setClass */
  const __QAT_CLASS__: boolean
  /** `style()`: the renderer's setStyle */
  const __QAT_STYLE__: boolean
  /** delegated `on()` handlers: the document dispatcher */
  const __QAT_DELEGATE__: boolean
  /** directly attached `on()` handlers */
  const __QAT_LISTEN__: boolean
  /** the delegated event types ('click|input'); '' is the full delegation table */
  const __QAT_EVENTS__: string
  /** `list()` (`{for}`): the renderer's setProperty (clearing a whole list) */
  const __QAT_LIST__: boolean
  /** `{for}` with `key={…}`: item accessors */
  const __QAT_LIST_KEY__: boolean
  /** `{for}` with an index: index accessors */
  const __QAT_LIST_INDEX__: boolean
  /** `transition:` leave animations delaying removal */
  const __QAT_TRANSITION__: boolean
  /** `{try}` boundaries and `render(…, { onError })`: error routing to the nearest handler */
  const __QAT_BOUNDARY__: boolean
}

export {}
