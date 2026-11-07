// @qatjs/ui/intl-load-az (10b B1, D284): Azerbaijani for qat/ui, loaded only by a page in it. The
// toolchain imports this (not intl-az) in each module that reads the registry: on a page whose
// <html lang> is az it awaits the words before those modules run — the registry is there for the first
// render — and a page that switches to az later (setLocale sets <html lang>) loads them then.
const d = globalThis.document?.documentElement
const is = () => /^az\b/i.test(d?.lang ?? '')
if (is()) await import('./az.js')
else if (d) new MutationObserver((_, o) => is() && (o.disconnect(), import('./az.js'))).observe(d, { attributeFilter: ['lang'] })
