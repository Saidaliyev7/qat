// Mechanical docs audit: every relative link and #anchor in docs/*.md, every `qat <cmd> --flag`
// mention (against the CLI's COMMANDS table), and every import from a Qat package in a code block
// (subpath against package.json exports; named imports against the module's real exports).
// Usage: node reports/14-d/docs-audit/check-docs.mjs [--json]
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = resolve(new URL('../../../', import.meta.url).pathname)
const docs = join(root, 'docs')
const findings = []
const add = (kind, file, line, what, verdict, note = '') => findings.push({ kind, file, line, what, verdict, note })

// ---------- markdown helpers
function slug(h) {
  return h
    .trim()
    .toLowerCase()
    .replace(/<[^>]+>/g, '')
    .replace(/[`*_~]/g, (c) => (c === '_' ? '_' : ''))
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-')
}
const anchorCache = new Map()
function anchorsOf(file) {
  if (anchorCache.has(file)) return anchorCache.get(file)
  const set = new Set()
  const seen = new Map()
  let fence = false
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence
    if (fence) continue
    const m = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line)
    if (m) {
      let s = slug(m[2])
      const n = seen.get(s) ?? 0
      seen.set(s, n + 1)
      set.add(n ? `${s}-${n}` : s)
    }
    for (const a of line.matchAll(/<a\s+(?:id|name)="([^"]+)"/g)) set.add(a[1])
  }
  anchorCache.set(file, set)
  return set
}

// ---------- CLI table
const cliSrc = readFileSync(join(root, 'packages/toolchain/src/cli.js'), 'utf8')
const tableSrc = cliSrc.slice(cliSrc.indexOf('const COMMANDS = {'), cliSrc.indexOf('\n}\n', cliSrc.indexOf('const COMMANDS = {')) + 2)
const COMMANDS = Function(`${tableSrc.replace('const COMMANDS =', 'return')}`)()
const SUBCOMMANDS = { i18n: ['extract'] }

// ---------- package exports
const pkgs = new Map()
for (const d of readdirSync(join(root, 'packages'))) {
  const f = join(root, 'packages', d, 'package.json')
  if (!existsSync(f)) continue
  const p = JSON.parse(readFileSync(f, 'utf8'))
  pkgs.set(p.name, { dir: join(root, 'packages', d), pkg: p })
}
function resolveSpec(spec) {
  let name, sub
  if (spec === 'qat/test' || spec.startsWith('qat/test/')) spec = '@' + spec // resolved by @qat/test/vitest (qat test)
  if (spec.startsWith('@')) {
    const [a, b, ...r] = spec.split('/')
    name = `${a}/${b}`
    sub = r.length ? './' + r.join('/') : '.'
  } else {
    const [a, ...r] = spec.split('/')
    name = a
    sub = r.length ? './' + r.join('/') : '.'
  }
  const p = pkgs.get(name)
  if (!p) return { ours: false }
  const e = p.pkg.exports
  if (!e) return { ours: true, ok: false, why: `${name} has no exports` }
  let target = typeof e === 'string' ? (sub === '.' ? e : null) : e[sub]
  if (target === undefined && typeof e === 'object') {
    for (const k of Object.keys(e))
      if (k.includes('*')) {
        const [pre, post] = k.split('*')
        if (sub.startsWith(pre) && sub.endsWith(post)) target = e[k]
      }
  }
  if (target == null) return { ours: true, ok: false, why: `"${sub}" not in ${name} exports (has: ${Object.keys(e).join(' ')})` }
  const pick = (t) => (typeof t === 'string' ? t : t.import ?? t.browser ?? t.node ?? t.default ?? (t.default && pick(t.default)))
  let file = pick(target)
  if (file && typeof file === 'object') file = pick(file)
  const types = typeof target === 'object' ? target.types : null
  return { ours: true, ok: true, file: file && join(p.dir, file), types: types && join(p.dir, types), name, sub }
}

// DOM for modules that touch it at load
try {
  const { Window } = await import(pathToFileURL(join(root, 'node_modules/happy-dom/lib/index.js')).href)
  const w = new Window({ url: 'http://localhost/' })
  for (const k of ['window', 'document', 'customElements', 'HTMLElement', 'Node', 'Element', 'Text', 'Comment', 'DocumentFragment', 'MutationObserver', 'Event', 'CustomEvent', 'location', 'history', 'navigator', 'localStorage', 'sessionStorage', 'HTMLTemplateElement', 'requestAnimationFrame', 'getComputedStyle', 'CSSStyleSheet', 'ShadowRoot', 'IntersectionObserver'])
    if (!(k in globalThis)) try { globalThis[k] = w[k] } catch {}
} catch (e) {
  console.error('happy-dom not loaded', e.message)
}
const modCache = new Map()
async function exportsOf(r) {
  const key = r.file
  if (modCache.has(key)) return modCache.get(key)
  let names = null, err = null
  try {
    if (!r.file || !existsSync(r.file)) throw new Error('entry file missing: ' + r.file)
    names = new Set(Object.keys(await import(pathToFileURL(r.file).href)))
  } catch (e) {
    err = e.message.split('\n')[0]
  }
  let typeText = ''
  if (r.types && existsSync(r.types)) typeText = readFileSync(r.types, 'utf8')
  const v = { names, err, typeText }
  modCache.set(key, v)
  return v
}

// ---------- walk docs
const files = readdirSync(docs).filter((f) => f.endsWith('.md')).sort()
for (const f of files) {
  const path = join(docs, f)
  const lines = readFileSync(path, 'utf8').split('\n')
  let fence = false
  let block = []
  let blockStart = 0
  const codeLines = [] // [lineNo, text]
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const ln = i + 1
    if (/^\s*(```|~~~)/.test(line)) {
      if (fence) {
        // imports in the finished block
        const text = block.join('\n')
        for (const m of text.matchAll(/(?:import|export)\s+(type\s+)?(?:([\w$]+)\s*,?\s*)?(?:\{([^}]*)\})?\s*(?:\*\s+as\s+\w+\s*)?from\s+['"]([^'"]+)['"]/g)) {
          const at = blockStart + text.slice(0, m.index).split('\n').length
          const spec = m[4]
          if (spec.startsWith('.') || spec.startsWith('node:') || spec.startsWith('/') || spec.startsWith('http')) continue
          const r = resolveSpec(spec)
          if (!r.ours) continue
          if (!r.ok) { add('import', f, at, spec, 'BROKEN-IMPORT', r.why); continue }
          const named = (m[3] ?? '').split(',').map((s) => s.trim()).filter(Boolean)
          const ex = await exportsOf(r)
          const want = []
          if (m[2]) want.push(['default', m[1] != null])
          for (const n of named) {
            const typeOnly = !!m[1] || n.startsWith('type ')
            want.push([n.replace(/^type\s+/, '').split(/\s+as\s+/)[0], typeOnly])
          }
          for (const [n, typeOnly] of want) {
            const inTypes = new RegExp(`\\b${n.replace('$', '\\$')}\\b`).test(ex.typeText)
            if (typeOnly) { if (!inTypes && ex.typeText) add('import', f, at, `${n} (type) from ${spec}`, 'MISSING-EXPORT?', 'not found in ' + r.types); continue }
            if (ex.names) { if (!ex.names.has(n)) add('import', f, at, `${n} from ${spec}`, inTypes ? 'TYPE-ONLY?' : 'MISSING-EXPORT', `module exports: ${[...ex.names].slice(0, 40).join(' ')}`) }
            else if (!inTypes) add('import', f, at, `${n} from ${spec}`, 'UNVERIFIED', `module did not load (${ex.err}); not in types either`)
          }
        }
        block = []
      } else blockStart = ln
      fence = !fence
      continue
    }
    if (fence) { block.push(line); codeLines.push([ln, line, true]); continue }
    // links (outside code)
    const noCode = line.replace(/`[^`]*`/g, '')
    for (const m of noCode.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)|^\s*\[[^\]]+\]:\s*(\S+)/g)) {
      const target = m[1] ?? m[2]
      if (/^(https?:|mailto:)/.test(target)) { add('link', f, ln, target, 'EXTERNAL', ''); continue }
      const [p, anchor] = target.split('#')
      const dest = p ? resolve(dirname(path), decodeURIComponent(p)) : path
      if (!existsSync(dest)) { add('link', f, ln, target, 'BROKEN-LINK', 'file does not exist: ' + dest.replace(root + '/', '')); continue }
      if (anchor != null && anchor !== '') {
        if (statSync(dest).isDirectory() || !dest.endsWith('.md')) { add('link', f, ln, target, 'ANCHOR-ON-NON-MD', ''); continue }
        if (!anchorsOf(dest).has(anchor)) add('link', f, ln, target, 'BROKEN-ANCHOR', `anchors in ${dest.replace(root + '/', '')}: ${[...anchorsOf(dest)].slice(0, 60).join(' ')}`)
        else add('link', f, ln, target, 'OK')
      } else add('link', f, ln, target, 'OK')
    }
    for (const m of line.matchAll(/`([^`]+)`/g)) codeLines.push([ln, m[1], false])
  }
  // CLI mentions
  for (const [ln, text] of codeLines) {
    for (const seg of text.split(/&&|\|\||;|\|(?=\s)/)) {
      const m = /(?:^|[\s(])(?:npx\s+|pnpm\s+(?:exec\s+)?)?qat\s+([a-z][a-z0-9]*)\b(.*)$/.exec(seg)
      if (!m) continue
      const cmd = m[1]
      const rest = m[2]
      if (!COMMANDS[cmd]) { add('cli', f, ln, `qat ${cmd}`, 'UNKNOWN-COMMAND?', seg.trim()); continue }
      const spec = COMMANDS[cmd]
      for (const fm of rest.matchAll(/(?:^|\s|\[)(--[a-z][a-z0-9-]*)(=\S*)?/g)) {
        const flag = fm[1]
        if (spec.flags.includes(flag) || spec.values.includes(flag)) add('cli', f, ln, `qat ${cmd} ${flag}`, 'OK')
        else add('cli', f, ln, `qat ${cmd} ${flag}`, 'UNKNOWN-FLAG', seg.trim())
      }
    }
  }
}

if (process.argv.includes('--json')) console.log(JSON.stringify(findings, null, 2))
else {
  const bad = findings.filter((x) => !['OK', 'EXTERNAL'].includes(x.verdict))
  const count = {}
  for (const x of findings) count[x.kind + ':' + x.verdict] = (count[x.kind + ':' + x.verdict] ?? 0) + 1
  console.log('counts', count)
  for (const x of bad) console.log(`${x.file}:${x.line}\t${x.kind}\t${x.verdict}\t${x.what}\t${x.note.slice(0, 300)}`)
}
