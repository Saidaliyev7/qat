// What is put into a page is text (D343): a stylesheet, an environment value, a plugin's tag. Put
// in with String.replace and a string, a `$&` in it was a replacement pattern — the page's own HTML
// landed inside the <style>.
import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { fillEnv } from '../src/adapters/runtime.js'
import { compress } from '../src/compress.js'

const dir = join(process.cwd(), 'packages/toolchain/test/.out/page-text')
const PATTERNS = "$& and $` and $' and $$ and $1"

describe('text put into a page', () => {
  it('qatjs compress: a stylesheet with `$&` in a `content:` is inlined as it is', async () => {
    rmSync(dir, { recursive: true, force: true })
    const write = (f: string, text: string) => (mkdirSync(join(dir, f, '..'), { recursive: true }), writeFileSync(join(dir, f), text))
    write('package.json', JSON.stringify({ name: 'page-text', private: true, type: 'module', dependencies: { '@qatjs/core': '*' } }))
    write('index.html', '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>t</title></head><body><div id="app"></div><script type="module" src="/src/main.js"></script></body></html>')
    write('src/global.css', `a::after { content: "${PATTERNS}" }\n`)
    write('src/main.js', "import './global.css'\nimport { render } from '@qatjs/core'\nimport App from './app.qx'\nrender(App, document.getElementById('app'))\n")
    write('src/app.qx', 'export default function App() {\n  return <a href="/x.pdf">x</a>\n}\n')
    mkdirSync(join(dir, 'node_modules/@qatjs'), { recursive: true })
    symlinkSync(join(process.cwd(), 'packages/qat'), join(dir, 'node_modules/@qatjs/core'), 'junction')
    await compress({ root: dir, log: null })
    const html = readFileSync(join(dir, 'dist/index.html'), 'utf8')
    expect(html).toContain(`content:"${PATTERNS}"`)
    // (and nothing of the page inside its own stylesheet)
    expect(html.match(/<script type="module"/g)).toHaveLength(1)
    expect(html.match(/<!doctype/gi)).toHaveLength(1)
  }, 60_000)

  it('a runtime variable’s value with `$&` in it is that value', () => {
    const page = '<html><head><script type="application/json" id="qat-env">{}</script></head><body></body></html>'
    const out = fillEnv(page, { PUBLIC_NOTE: PATTERNS })
    expect(JSON.parse(/<script type="application\/json" id="qat-env">(.*?)<\/script>/.exec(out)![1])).toEqual({ PUBLIC_NOTE: PATTERNS })
  })
})
