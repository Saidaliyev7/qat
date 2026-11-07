// SPDX-License-Identifier: MIT
// `@qatjs/core/style`: scoped component styles (imported by compiled `<style>`).

const added = new Set<string>()

/**
 * Add a component's scoped CSS once, as a constructed stylesheet in `document.adoptedStyleSheets`.
 * `qatjs compress` extracts the CSS to a file instead.
 * @example css('q-1a2b3c', '.title[q-1a2b3c] { color: red }')
 */
export function css(id: string, text: string): void {
  if (added.has(id)) return
  added.add(id)
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(text)
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
}
