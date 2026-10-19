/**
 * Project-level checks (`qat check`): compile every file, then validate component usages across
 * files — events, `bind:` and `ref` on components against the child's `emits`/`expose` (SPEC §6).
 */
import type { CompileOptions } from './context'
import { type Diagnostic, diag } from './diagnostics'
import { type CompileResult, compile } from './index'

export interface CheckOptions {
  /** package.json#qat.lint */
  lint?: CompileOptions['lint']
  /** the project's global styles and Tailwind: enables the class and token checks */
  styles?: CompileOptions['styles']
  /** reads files the sources import (component stylesheets of .tsx files) */
  readFile?: CompileOptions['readFile']
}

const dirname = (f: string) => (f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : '.')
function resolve(from: string, spec: string): string {
  const parts = (dirname(from) + '/' + spec).split('/')
  const out: string[] = []
  for (const p of parts) {
    if (p === '..') out.pop()
    else if (p !== '.' && p !== '') out.push(p)
  }
  return (from.startsWith('/') ? '/' : '') + out.join('/')
}

/** check a set of files (path → source); returns all diagnostics, sorted by file and position */
export function check(files: Record<string, string>, options: CheckOptions = {}): Diagnostic[] {
  const results = new Map<string, CompileResult>()
  for (const [file, src] of Object.entries(files)) results.set(file, compile(src, { filename: file, lint: options.lint, styles: options.styles, readFile: options.readFile }))
  const out: Diagnostic[] = []
  for (const [file, r] of results) {
    out.push(...r.diagnostics)
    for (const use of r.meta.usages) {
      const imp = r.meta.imports.find((i) => i.specifiers.some((s) => s.local === use.name))
      if (!imp || !imp.source.startsWith('.')) continue
      const target = [resolve(file, imp.source), resolve(file, imp.source) + '.qx'].find((f) => results.has(f))
      if (!target) continue
      const exported = imp.specifiers.find((s) => s.local === use.name)!.imported
      const child = results.get(target)!.meta.components.find((c) => c.exported === exported)
      if (!child) continue
      const src = files[file]
      // reported on the attribute
      const at = (code: string, key: string, args: Record<string, string>) => {
        const a = use.attrs.find((x) => x.key === key) ?? use
        out.push(diag(code, src, file, a.start, a.end, { component: use.name, file: target, ...args }))
      }
      for (const ev of use.events)
        if (!child.hasEmits || (child.emits && !child.emits.has(ev))) at('QX-EVENT-UNDECLARED', 'on:' + ev, { name: ev })
      for (const b of use.binds)
        if (!child.hasEmits || (child.emits && !child.emits.has('update:' + b))) at('QX-BIND-UNDECLARED', 'bind:' + b, { name: b })
      if (use.ref && !child.hasExpose) at('QX-REF-NO-EXPOSE', 'ref', {})
    }
  }
  return out.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.start - b.start))
}
