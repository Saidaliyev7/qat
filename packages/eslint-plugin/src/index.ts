/**
 * @qatjs/eslint-plugin — `qatjs check` through ESLint. One engine: the rule `qat/check` runs the Qat
 * compiler's own diagnostics (`check()` from @qatjs/compiler, with `package.json#qat.lint`) and
 * reports each one as an ESLint message — the Qat code in the text, the compiler's fix-it as the
 * fix, further fix-its as suggestions. Nothing is re-implemented here.
 *
 * - `.qx` files are parsed by `parser` (an empty Program: ESLint never sees `.qx` syntax, and the
 *   rule reports everything).
 * - `.tsx`/`.jsx` files are checked when they import `@qatjs/core` (they keep the project's own parser).
 * - `processor` maps each message's severity to the diagnostic's (a `warning` diagnostic is an
 *   ESLint warning even when the rule is set to `error`; the rule's level is the ceiling).
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { check, type Diagnostic } from '@qatjs/compiler'
import type { ESLint, Linter, Rule } from 'eslint'

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }

type LintLevels = Record<string, 'off' | 'warn' | 'error'>
type Fix = NonNullable<Diagnostic['fix']>

/** a `.qx` file, or a `.tsx`/`.jsx` file that imports qat (or names it as its JSX import source) */
export function isQatFile(filename: string, text: string): boolean {
  if (/\.qx$/.test(filename)) return true
  if (!/\.[jt]sx$/.test(filename)) return false
  return /\b(?:from\s*|import\s*\(?\s*)['"]@qatjs\/core(?:\/[^'"]*)?['"]|@jsxImportSource\s+@qatjs\/core\b/.test(text)
}

/** package.json#qat.lint of the nearest package.json (as `qatjs check` reads it), cached by mtime */
const packages = new Map<string, { mtime: number; lint: LintLevels | undefined }>()
export function lintLevels(dir: string): LintLevels | undefined {
  for (let d = resolve(dir); ; d = dirname(d)) {
    const file = join(d, 'package.json')
    if (existsSync(file)) {
      try {
        const mtime = statSync(file).mtimeMs
        const hit = packages.get(file)
        if (hit && hit.mtime === mtime) return hit.lint
        const lint = JSON.parse(readFileSync(file, 'utf8')).qat?.lint as LintLevels | undefined
        packages.set(file, { mtime, lint })
        return lint
      } catch {
        return undefined
      }
    }
    if (dirname(d) === d) return undefined
  }
}

/** components the file imports by a relative path (for the cross-file checks: events, bind:, ref) */
function imported(file: string, text: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const m of text.matchAll(/\bfrom\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
    const base = resolve(dirname(file), m[1])
    for (const f of [base, base + '.qx']) {
      if (f === file || !/\.(qx|[jt]sx)$/.test(f) || !existsSync(f)) continue
      try {
        out[f] = readFileSync(f, 'utf8')
      } catch {
        // unreadable: the check on it is skipped
      }
      break
    }
  }
  return out
}

/**
 * The compiler's diagnostics for one file: `check()` on it and the components it imports (so the
 * cross-file rules see the children's `emits`/`expose`), keeping this file's own.
 */
export function diagnose(filename: string, text: string, { cwd = process.cwd(), lint = lintLevels(dirname(filename)) }: { cwd?: string; lint?: LintLevels } = {}): Diagnostic[] {
  // names relative to cwd, as `qatjs check` prints them (absolute outside it)
  const name = (f: string) => {
    const r = relative(cwd, f)
    return r.startsWith('..') || isAbsolute(r) ? f : r.split(sep).join('/')
  }
  const file = resolve(cwd, filename)
  const files: Record<string, string> = {}
  for (const [f, src] of Object.entries(imported(file, text))) files[name(f)] = src
  files[name(file)] = text
  return check(files, { lint }).filter((d) => d.file === name(file))
}

const rule: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: { description: 'Qat compiler diagnostics (the same as `qatjs check`), with its fix-its' },
    fixable: 'code',
    hasSuggestions: true,
    schema: [],
    messages: {
      error: '{{code}}: {{message}}',
      warning: '{{code}}: {{message}}',
      fix: '{{message}}',
    },
  },
  create(context) {
    const filename = context.physicalFilename ?? context.filename
    const source = context.sourceCode
    if (!isQatFile(filename, source.text)) return {}
    return {
      Program() {
        let diagnostics: Diagnostic[]
        try {
          diagnostics = diagnose(filename, source.text, { cwd: context.cwd })
        } catch (e) {
          context.report({ loc: { line: 1, column: 0 }, messageId: 'error', data: { code: 'QX-INTERNAL', message: `the Qat compiler failed on this file: ${(e as Error).message}` } })
          return
        }
        const length = source.text.length
        const at = (offset: number) => source.getLocFromIndex(Math.max(0, Math.min(offset, length)))
        const apply = (fix: Fix) => (fixer: Rule.RuleFixer) => fix.edits.map((e) => fixer.replaceTextRange([e.start, e.end], e.text))
        for (const d of diagnostics) {
          const fixes = [d.fix, ...(d.fixes ?? [])].filter((f): f is Fix => !!f)
          context.report({
            loc: { start: at(d.start), end: at(d.end) },
            messageId: d.severity,
            data: { code: d.code, message: d.message },
            fix: d.fix ? apply(d.fix) : null,
            suggest: fixes.map((f) => ({ messageId: 'fix', data: { message: f.message }, fix: apply(f) })),
          })
        }
      },
    }
  },
}

/** `.qx` for ESLint: an empty module (with the file's full range); `qat/check` reports everything */
export const parser: Linter.Parser = {
  meta: { name: '@qatjs/eslint-plugin/parser', version },
  parseForESLint(code: string) {
    const lines = code.split(/\r\n|[\r\n\u2028\u2029]/)
    const ast = {
      type: 'Program',
      body: [],
      sourceType: 'module',
      comments: [],
      tokens: [],
      range: [0, code.length],
      loc: { start: { line: 1, column: 0 }, end: { line: lines.length, column: lines[lines.length - 1].length } },
    }
    return { ast: ast as any, visitorKeys: { Program: [] } }
  },
}

/** the file as one block; messages of `qat/check` get the severity of their diagnostic (at most the rule's) */
export const processor: Linter.Processor = {
  meta: { name: '@qatjs/eslint-plugin/processor', version },
  supportsAutofix: true,
  preprocess: (text: string) => [text],
  postprocess: (messages: Linter.LintMessage[][]) =>
    messages.flat().map((m) => (m.ruleId && /(^|\/)check$/.test(m.ruleId) && m.messageId === 'warning' ? { ...m, severity: 1 as const } : m)),
}

export interface QatPlugin extends ESLint.Plugin {
  meta: { name: string; version: string }
  rules: { check: Rule.RuleModule }
  processors: { qat: Linter.Processor }
  configs: { recommended: Linter.Config[] }
}

const plugin: QatPlugin = {
  meta: { name: '@qatjs/eslint-plugin', version },
  rules: { check: rule },
  processors: { qat: processor },
  configs: { recommended: [] },
}

/** `import qat from '@qatjs/eslint-plugin'; export default [...qat.configs.recommended]` */
plugin.configs.recommended = [
  {
    name: 'qat/recommended/qx',
    files: ['**/*.qx'],
    plugins: { qat: plugin },
    processor: processor,
    languageOptions: { parser },
    rules: { 'qat/check': 'error' },
  },
  {
    // the project's own parser (typescript-eslint for .tsx) parses these; the rule skips files that do not import qat
    name: 'qat/recommended/tsx',
    files: ['**/*.tsx', '**/*.jsx'],
    plugins: { qat: plugin },
    processor: processor,
    languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
    rules: { 'qat/check': 'error' },
  },
]

export const rules = plugin.rules
export const configs = plugin.configs
export default plugin
