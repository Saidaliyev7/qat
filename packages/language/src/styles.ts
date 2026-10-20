/**
 * The project's styles for the class and token checks (additions §5.1): every stylesheet linked
 * from `index.html` or imported (plainly, not `with { scope: 'component' }`) by its entry module,
 * following `@import`s; and Tailwind when the project uses it — the utility set is resolved with
 * Tailwind's own compiler over the class candidates found in the sources.
 */
import { indexCSS, type ProjectStyles } from '@qat/compiler'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const read = (f: string) => (existsSync(f) ? readFileSync(f, 'utf8') : null)

/** global stylesheets: path → CSS */
export function globalStylesheets(root: string): Map<string, string> {
  const sheets = new Map<string, string>()
  const add = (f: string) => {
    if (sheets.has(f)) return
    const css = read(f)
    if (css === null) return
    sheets.set(f, css)
    for (const m of css.matchAll(/@import\s+(?:url\()?["']([^"']+)["']/g)) if (m[1].startsWith('.')) add(resolve(dirname(f), m[1]))
  }
  const html = read(join(root, 'index.html')) ?? ''
  const at = (href: string) => (href.startsWith('/') ? join(root, href) : resolve(root, href))
  for (const m of html.matchAll(/<link\b[^>]*rel=["']?stylesheet[^>]*>/gi)) {
    const href = /href=["']([^"']+)["']/.exec(m[0])?.[1]
    if (href && !/^\w+:/.test(href)) add(at(href))
  }
  for (const m of html.matchAll(/<script\b[^>]*type=["']module["'][^>]*src=["']([^"']+)["']/gi)) {
    const entry = at(m[1])
    for (const im of (read(entry) ?? '').matchAll(/import\s+["']([^"']+\.css)["']\s*(with\s*\{[^}]*\})?/g)) if (!im[2]?.includes('component')) add(resolve(dirname(entry), im[1]))
  }
  return sheets
}

/**
 * stylesheets index.html links from elsewhere (`https:…`, `//cdn…`): their classes cannot be read,
 * so "no rule defines this class" cannot be said (`qat check` then skips QX-CLASS-UNKNOWN and
 * QX-TOKEN-UNKNOWN, D141)
 */
export function externalStylesheets(root: string): string[] {
  const html = read(join(root, 'index.html')) ?? ''
  return [...html.matchAll(/<link\b[^>]*rel=["']?stylesheet[^>]*>/gi)].map((m) => /href=["']([^"']+)["']/.exec(m[0])?.[1] ?? '').filter((h) => /^(\w+:|\/\/)/.test(h))
}

/** the classes and custom properties of the global stylesheets, plus Tailwind's utilities */
export async function projectStyles(root: string, sources: Record<string, string> = {}): Promise<ProjectStyles> {
  const sheets = globalStylesheets(root)
  const classes = new Set<string>()
  const vars = new Set<string>()
  for (const css of sheets.values()) {
    const ix = indexCSS(css)
    ix.classes.forEach((c) => classes.add(c))
    ix.vars.forEach((v) => vars.add(v))
  }
  const styles: ProjectStyles = { classes, vars }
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
