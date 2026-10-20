// A prerendered page (prerender.mjs wrote its HTML) becomes the app without a flash: the app renders
// next to the static copy, and the copy is removed in the same task as the app's first mount, before
// the browser paints (the site layout, the 404 and the error page call `rendered()` from `mount`).
// If the app never renders (a chunk that fails to load), the static page stays, and still works as
// a page. There is no hydration: the static nodes are discarded, not adopted (Phase 7 replaces this
// with `qat compress --static` and resume).
let prerendered = []

/** before render(): note the static copy, and the scroll position for the router to restore */
export function takeover(app) {
  prerendered = [...app.childNodes]
  // (the router restores history.state.y on its first render; a #hash already scrolled the page)
  if (prerendered.length) history.replaceState({ ...history.state, y: scrollY }, '')
}

/** the app's first render is in the document: the static copy goes */
export function rendered() {
  for (const n of prerendered) n.remove()
  prerendered = []
}
