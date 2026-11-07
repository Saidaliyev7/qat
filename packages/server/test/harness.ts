// Server render, then resume in the (happy-dom) document: compile a set of .qx/.js files twice — a
// server variant (its imports resolved to the server entries, as a server build does) and a client
// variant — and run each in a fresh module graph (vi.resetModules), as a server and a browser would.
import { mkdirSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { compile, compileRoutes } from '@qatjs/compiler'
import { vi } from 'vitest'

const pkg = process.cwd() + '/packages/server/'
const out = pkg + 'test/.out/'
mkdirSync(out, { recursive: true })
// (a file URL: an absolute Windows path is not an import specifier outside vitest's loader — the delta test's server worker)
const dist = (f: string) => JSON.stringify(pathToFileURL(pkg + 'dist/' + f).href)

/** what a server build resolves differently */
export const SERVER_ALIASES: Record<string, string> = {
  '@qatjs/resume': dist('resume.js'),
  '@qatjs/resume/later': dist('resume.js'),
  '@qatjs/resume/delta': dist('resume.js'),
  '@qatjs/resume/element': dist('stubs.js'),
  '@qatjs/router': JSON.stringify('@qatjs/router/server'),
  '@qatjs/head': dist('head.js'),
  '@qatjs/core/element': dist('element.js'),
  '@qatjs/core/style': dist('stubs.js'),
  '@qatjs/core/portal': dist('stubs.js'),
  '@qatjs/federate': dist('federate.js'),
}

let n = 0

function write(files: Record<string, string>, side: 'server' | 'client', id: string, more?: (file: string) => Record<string, unknown>) {
  const name = (f: string) => `${id}-${side}-${f.replace(/[^\w]/g, '_')}.mjs`
  for (const [f, src] of Object.entries(files)) {
    let code: string
    if (/\.(qx|tsx)$/.test(f)) {
      const r = compile(src, { filename: f, resume: 'later', ...more?.(f) })
      const errors = r.diagnostics.filter((d) => d.severity === 'error')
      if (errors.length) throw new Error(f + ': ' + errors.map((d) => `${d.code} ${d.message}`).join('\n'))
      code = r.code
    } else if (/routes\.js$/.test(f)) code = compileRoutes(src, { filename: f, resume: true, mode: 'server' }).code
    else code = src
    code = code.replace(/(from |import |import\()(['"])([^'"]+)\2/g, (m, kw, _q, spec) => {
      if (side === 'server' && SERVER_ALIASES[spec]) return kw + SERVER_ALIASES[spec]
      const local = spec.replace(/^\.\//, '')
      if (local in files) return kw + JSON.stringify('./' + name(local))
      return m
    })
    writeFileSync(out + name(f), code)
  }
  return out + name(Object.keys(files)[0])
}

/** compile `files` (the first is the entry) for both sides; `client`: the browser side's further options, by file */
export function build(files: Record<string, string>, client?: (file: string) => Record<string, unknown>) {
  const id = `${process.pid}-${Date.now().toString(36)}-${++n}`
  // (as `qatjs compress` builds the server side: a recording or live client keeps a never-written
  // state a signal, and a derived one — the server makes the same choice, so the same markup)
  const same = (f: string) => (client?.(f)?.record ? { optimize: { constState: false, inlineDerived: false } } : {})
  return { server: write(files, 'server', id, same), client: write(files, 'client', id, client) }
}

export const TEMPLATE = '<!doctype html><html><head><title>Test</title></head><body><div id="app"></div><script type="module" src="/main.js"></script></body></html>'

/** render `entry`'s default export on the server: the whole streamed page */
export async function serverRender(entry: string, url = 'http://localhost/', o: Record<string, unknown> = {}) {
  vi.resetModules()
  const server = await import('@qatjs/server')
  const app = (await import(/* @vite-ignore */ entry)).default
  const handler = server.createHandler({ app, template: TEMPLATE, mode: 'server', ...o } as any)
  const res = await handler(new Request(url))
  return { status: res.status, html: await res.text(), server, res }
}

/**
 * Put the server's page in the document and resume it: the client entry is imported (which loads
 * @qatjs/resume) and its default export rendered with `render()` from `@qatjs/core`, as main.js would.
 */
export async function resume(html: string, entry: string, before?: () => void) {
  // (resume sets __qatr when its first pass ends; a test may trap it)
  if (!Object.getOwnPropertyDescriptor(globalThis, '__qatr')?.set) delete (globalThis as any).__qatr
  const body = /<body[^>]*>([\s\S]*)<\/body>/i.exec(html)![1].replace(/<script[^>]*type="module"[^>]*><\/script>/g, '')
  const headHTML = /<head[^>]*>([\s\S]*)<\/head>/i.exec(html)![1].replace(/<script>[\s\S]*?<\/script>/, '')
  document.head.innerHTML = headHTML
  document.body.innerHTML = body
  before?.()
  vi.resetModules()
  const qat = await import('@qatjs/core')
  // (a resumable build imports @qatjs/resume first, before the app's modules)
  await import('@qatjs/resume')
  const mod = await import(/* @vite-ignore */ entry)
  const root = document.getElementById('app')!
  const dispose = qat.render(mod.default.navigate ? mod.default : () => qat.component(mod.default, {}), root)
  // (the first pass ends in a task, after the router's modules arrive)
  await new Promise((r) => setTimeout(r, 5))
  for (let i = 0; i < 300 && !(globalThis as any).__qatr && document.getElementById('qat-state'); i++) await new Promise((r) => setTimeout(r, 10))
  return { root, dispose, qat, mod }
}

/** every node under `root` (elements, text, comments), in document order */
export function nodes(root: Node): Node[] {
  const all: Node[] = []
  const walk = (n: Node) => {
    for (let c = n.firstChild; c; c = c.nextSibling) all.push(c), walk(c)
  }
  walk(root)
  return all
}

export const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms))
