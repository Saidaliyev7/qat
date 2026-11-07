/**
 * The project's styles for the class and token checks (additions §5.1): every stylesheet linked
 * from `index.html` or imported (plainly, not `with { scope: 'component' }`) anywhere in the import
 * graph of its module scripts, following `@import`s (9b B4); and Tailwind when the project uses it — the utility set is resolved with
 * Tailwind's own compiler over the class candidates found in the sources.
 */
import { indexCSS, type ProjectStyles } from '@qatjs/compiler'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const read = (f: string) => (existsSync(f) ? readFileSync(f, 'utf8') : null)

/** a module's relative import, as the file it names (the extension and index.* tried) */
const MODULE = ['', '.qx', '.tsx', '.ts', '.jsx', '.js', '.mjs', '/index.qx', '/index.tsx', '/index.ts', '/index.js']
const moduleAt = (from: string, spec: string) => MODULE.map((x) => resolve(dirname(from), spec) + x).find((f) => existsSync(f) && !/\/$/.test(f) && /\.(qx|[jt]sx?|mjs)$/.test(f))

/**
 * global stylesheets: path → CSS. A stylesheet anything on the page loads is global — CSS is not
 * scoped — so: those `index.html` links, and every plain CSS import reachable from its module
 * scripts through the import graph (a component's own `import './badge.css'` included; dynamic
 * imports and the route table's `page()`/`layout()` modules too: they load into the same page), with
 * the `@import`s inside them, relative or from a package (`@qatjs/ui/theme/tokens.css`).
 */
export function globalStylesheets(root: string): Map<string, string> {
  return collect(root).sheets
}

/** the stylesheets from `index.html` (or, given `from`, from that module alone), and the modules reached */
function collect(root: string, from?: string): { sheets: Map<string, string>; seen: Set<string> } {
  const sheets = new Map<string, string>()
  const seen = new Set<string>()
  const req = createRequire(resolve(root, 'package.json'))
  const add = (f: string) => {
    if (sheets.has(f)) return
    const css = read(f)
    if (css === null) return
    sheets.set(f, css)
    for (const m of css.matchAll(/@import\s+(?:url\()?["']([^"']+)["']/g)) {
      if (m[1].startsWith('.')) add(resolve(dirname(f), m[1]))
      // (a package's stylesheet; `@import 'tailwindcss'` resolves to its JS — Tailwind is read on its own)
      else if (!/^\w+:|^\/\//.test(m[1]))
        try {
          const at = req.resolve(m[1])
          if (at.endsWith('.css')) add(at)
        } catch {}
    }
  }
  const visit = (file: string) => {
    if (seen.has(file) || file.includes('node_modules')) return
    seen.add(file)
    const code = read(file) ?? ''
    for (const im of code.matchAll(/(?<![\w$.])import\s+(?:[\w$*{}\s,]+\s+from\s+)?["']([^"']+)["'](\s*with\s*\{[^}]*\})?/g)) {
      const spec = im[1]
      if (/\.css$/.test(spec)) {
        if (im[2]?.includes('component')) continue
        if (spec.startsWith('.')) add(resolve(dirname(file), spec))
        else
          try {
            add(req.resolve(spec))
          } catch {}
      } else if (spec.startsWith('.')) {
        const next = moduleAt(file, spec)
        if (next) visit(next)
      }
    }
    // (a module loaded later loads its stylesheets into the same page: a dynamic import, and a
    // route's page, layout or catch module — `page('./pages/x.qx')` — the router imports)
    for (const m of code.matchAll(/(?<![\w$.])(?:import|page|layout)\(\s*["'](\.[^"']+)["']|\bcatch:\s*["'](\.[^"']+)["']/g)) {
      const next = moduleAt(file, m[1] ?? m[2])
      if (next) visit(next)
    }
  }
  if (from) return visit(from), { sheets, seen }
  const html = read(join(root, 'index.html')) ?? ''
  const at = (href: string) => (href.startsWith('/') ? join(root, href) : resolve(root, href))
  for (const m of html.matchAll(/<link\b[^>]*rel=["']?stylesheet[^>]*>/gi)) {
    const href = /href=["']([^"']+)["']/.exec(m[0])?.[1]
    if (href && !/^\w+:/.test(href)) add(at(href))
  }
  for (const m of html.matchAll(/<script\b[^>]*type=["']module["'][^>]*src=["']([^"']+)["']/gi)) visit(at(m[1]))
  return { sheets, seen }
}

/**
 * stylesheets index.html links from elsewhere (`https:…`, `//cdn…`): their classes cannot be read,
 * so "no rule defines this class" cannot be said (`qatjs check` then skips QX-CLASS-UNKNOWN and
 * QX-TOKEN-UNKNOWN, D141)
 */
export function externalStylesheets(root: string): string[] {
  const html = read(join(root, 'index.html')) ?? ''
  return [...html.matchAll(/<link\b[^>]*rel=["']?stylesheet[^>]*>/gi)].map((m) => /href=["']([^"']+)["']/.exec(m[0])?.[1] ?? '').filter((h) => /^(\w+:|\/\/)/.test(h))
}

/** the classes and custom properties of the global stylesheets, plus Tailwind's utilities */
export async function projectStyles(root: string, sources: Record<string, string> = {}): Promise<ProjectStyles> {
  const { sheets, seen } = collect(root)
  const classes = new Set<string>()
  const vars = new Set<string>()
  for (const css of sheets.values()) {
    const ix = indexCSS(css)
    ix.classes.forEach((c) => classes.add(c))
    ix.vars.forEach((v) => vars.add(v))
  }
  // (a module no entry reaches: what its own imports bring — a qat/ui copy nothing imports yet is
  // checked as it would be once imported, not against a page that does not load it)
  const owned = new Map<string, Set<string> | undefined>()
  const own = (file: string) => {
    const abs = resolve(root, file)
    if (seen.has(abs) || !existsSync(abs)) return undefined
    if (!owned.has(abs)) owned.set(abs, new Set([...collect(root, abs).sheets.values()].flatMap((css) => [...indexCSS(css).classes])))
    return owned.get(abs)
  }
  const styles: ProjectStyles = { classes, vars, own }
  const pkg = JSON.parse(read(join(root, 'package.json')) ?? '{}')
  const usesTailwind = !!(pkg.dependencies?.tailwindcss || pkg.devDependencies?.tailwindcss) || [...sheets.values()].some((c) => /@import\s+["']tailwindcss["']/.test(c))
  if (!usesTailwind) return styles
  const req = createRequire(join(root, 'package.json'))
  let tw: any
  try {
    tw = await import(pathToFileURL(req.resolve('tailwindcss')).href)
  } catch {
    return styles // detected but not installed: no utility set (QX-CLASS-UNKNOWN would be noise)
  }
  const entry = [...sheets.entries()].find(([, c]) => /@import\s+["']tailwindcss["']/.test(c))
  const compiler = await (tw.compile ?? tw.default.compile)(entry?.[1] ?? '@import "tailwindcss";', {
    base: entry ? dirname(entry[0]) : root,
    loadStylesheet: async (id: string, base: string) => {
      const path = id === 'tailwindcss' ? req.resolve('tailwindcss/index.css') : id.startsWith('.') ? resolve(base, id) : req.resolve(id)
      return { path, base: dirname(path), content: readFileSync(path, 'utf8') }
    },
  })
  // candidates: every class-like token in the sources; Tailwind keeps the ones that are utilities
  const candidates = new Set<string>()
  for (const src of Object.values(sources)) for (const m of src.matchAll(/class(?::[\w-]+)?=["']([^"']+)["']/g)) m[1].split(/\s+/).forEach((c) => c && candidates.add(c))
  const generated = indexCSS(compiler.build([...candidates]))
  const utilities = new Set([...generated.classes].map((c) => c.replace(/\\/g, '')))
  // utilities in use are classes (also for the nearest-name fix-it); every theme variable is a token
  utilities.forEach((c) => classes.add(c))
  generated.vars.forEach((v) => vars.add(v))
  indexCSS(readFileSync(req.resolve('tailwindcss/theme.css'), 'utf8')).vars.forEach((v) => vars.add(v))
  styles.tailwind = (name) => utilities.has(name) || candidates.has(name) && compiler.build([name]).includes('.' + cssEscape(name))
  return styles
}

const cssEscape = (s: string) => s.replace(/[^\w-]/g, (c) => '\\' + c)
