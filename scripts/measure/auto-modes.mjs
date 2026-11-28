// 10b B5's gate (D290): on docs, shop, admin and the scale app, every route as `mode: 'auto'` — what
// auto picks, beside the mode written by hand (or the app's default), and whether the pick fails the
// render-mode checks (it never may).
//   node scripts/measure/auto-modes.mjs
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { autoModes } from '../../packages/toolchain/src/auto-mode.js'
import { modules } from '../../packages/toolchain/src/unused.js'

const repo = join(import.meta.dirname, '../..')
const { check, routeTables } = await import(createRequire(join(repo, 'packages/toolchain/package.json')).resolve('@qatjs/compiler'))
const rows = []
for (const app of ['examples/docs', 'examples/shop', 'examples/admin', 'benchmarks/scale/app']) {
  const root = join(repo, app)
  const file = join(root, 'src/routes.js')
  if (!existsSync(file)) continue
  const src = readFileSync(file, 'utf8')
  const hand = Object.fromEntries((routeTables({ [file]: src })[0]?.sites ?? []).map((s) => [s.path, s.mode ?? 'client']))
  // (every page's mode: auto — a written one replaced, a missing one added)
  const all = src
    .replace(/mode\s*:\s*(['"])(client|server|static|island)\1/g, "mode: 'auto'")
    .replace(/page\((['"][^'"]+['"])\)/g, "page($1, { mode: 'auto' })")
    .replace(/page\((['"][^'"]+['"]),\s*\{(?!\s*mode:)/g, "page($1, { mode: 'auto',")
  const { modes, decisions } = autoModes(root, file, all)
  // (the picks, written back at each literal: the checks must pass for every route)
  let picked = all
  for (const s of [...(routeTables({ [file]: all })[0]?.sites ?? [])].filter((s) => s.modeAt).sort((a, b) => b.modeAt.start - a.modeAt.start))
    picked = picked.slice(0, s.modeAt.start) + `'${modes[s.path] ?? 'client'}'` + picked.slice(s.modeAt.end)
  /** @type {Record<string, string>} */ const files = {}
  /** @type {Record<string, string>} */ const mods = {}
  for (const f of modules(root)) (/\.(qx|tsx|jsx)$/.test(f) ? files : mods)[f] = readFileSync(f, 'utf8')
  const errors = check(files, { modules: { ...mods, [file]: picked }, perRoute: true }).filter((d) => d.severity === 'error' && /^QX-(SERVER|ISLAND|STATIC|ROUTE)/.test(d.code))
  const same = Object.keys(modes).filter((p) => modes[p] === (hand[p] ?? 'client')).length
  const differ = Object.keys(modes).filter((p) => modes[p] !== (hand[p] ?? 'client')).map((p) => `${p}: ${hand[p] ?? 'client'} → ${modes[p]}`)
  const reasons = {}
  for (const d of decisions) reasons[d.reason] = (reasons[d.reason] ?? 0) + 1
  rows.push({ app, reasons, routes: Object.keys(modes).length, same, differ: differ.slice(0, 12), moreDiffer: Math.max(0, differ.length - 12), checkErrors: errors.map((d) => `${d.code} ${d.file?.replace(root, '')}:${d.line}`) })
}
console.log(JSON.stringify(rows, null, 2))
