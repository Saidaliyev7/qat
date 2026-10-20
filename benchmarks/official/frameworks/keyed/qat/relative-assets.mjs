// `qat compress` writes root-absolute URLs (/assets/…) into dist/index.html: it assumes the app is
// served at the origin's root. The harness serves it at /frameworks/keyed/qat/dist/, so the page's
// own URLs are made relative. Only `"/assets/` attribute values change; the chunks import each
// other relatively already, and /css/currentStyle.css (the harness's shared sheet) stays absolute.
import { readFileSync, writeFileSync } from 'node:fs'

const file = new URL('./dist/index.html', import.meta.url)
const html = readFileSync(file, 'utf8')
const out = html.replaceAll('"/assets/', '"./assets/')
if (out === html) throw new Error('relative-assets: no /assets/ URL in dist/index.html')
writeFileSync(file, out)
