// `qatjs migrate --ai` (D123): each `// TODO:qat` left by migrate goes to the agent connected to a
// running `qatjs mcp` (its local socket; the agent answers through MCP sampling), with what it
// needs — the file, the original React code, the React → Qat dictionary and the project's
// AGENTS.md. The proposal is shown as a diff and applied only when confirmed; `qatjs check` runs at
// the end. Nothing is sent anywhere else: the agent is the one the user connected.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import { dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { socketPath } from './mcp.js'
import { relativeURL } from './paths.js'

/** every `// TODO:qat` in the project's sources: file, line, text */
export function todos(/** @type {string} */ dir) {
  /** @type {{ file: string, line: number, text: string }[]} */
  const out = []
  const walk = (/** @type {string} */ d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name)
      if (e.isDirectory()) !/^(node_modules|dist|\.git)$/.test(e.name) && walk(p)
      else if (/\.(qx|tsx|jsx|ts|js)$/.test(e.name) && !/\.react\.[jt]sx?$/.test(e.name))
        readFileSync(p, 'utf8')
          .split('\n')
          .forEach((l, i) => /\/\/ TODO:qat\b/.test(l) && out.push({ file: p, line: i + 1, text: l.trim().replace(/^\/\/ TODO:qat:?\s*/, '') }))
    }
  }
  walk(resolve(dir))
  return out
}

/** a line diff (LCS) as unified-style text: what the user confirms */
export function diff(/** @type {string} */ a, /** @type {string} */ b, /** @type {string} */ name) {
  const x = a.split('\n')
  const y = b.split('\n')
  const n = x.length
  const m = y.length
  const L = Array.from({ length: n + 1 }, () => new Int32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1])
  /** @type {string[]} */ const out = [`--- ${name}`, `+++ ${name} (proposed)`]
  let i = 0
  let j = 0
  /** @type {string[]} */ let hunk = []
  let context = 0
  const flush = () => (hunk.length && out.push(...hunk), (hunk = []))
  while (i < n || j < m) {
    if (i < n && j < m && x[i] === y[j]) {
      if (context < 2 && hunk.length) hunk.push('  ' + x[i]), context++
      else flush()
      i++, j++
    } else if (j < m && (i === n || L[i][j + 1] >= L[i + 1][j])) hunk.push('+ ' + y[j++]), (context = 0)
    else hunk.push('- ' + x[i++]), (context = 0)
  }
  flush()
  return out.join('\n')
}

/** the React → Qat dictionary (the docs' first page) and the project's AGENTS.md, for the prompt */
function guidance(/** @type {string} */ dir) {
  const docs = [join(import.meta.dirname, '../docs/README.md'), join(import.meta.dirname, '../../../docs/README.md')].find(existsSync)
  const readme = docs ? readFileSync(docs, 'utf8') : ''
  const dict = /## React → Qat[\s\S]*?(?=\n## )/.exec(readme)?.[0] ?? readme.slice(0, 6000)
  const agents = [join(dir, 'AGENTS.md'), join(dirname(dir), 'AGENTS.md')].find(existsSync)
  return `${dict}\n\n${agents ? readFileSync(agents, 'utf8') : ''}`.trim()
}

/** one question to the agent, through the running `qatjs mcp` */
function askAgent(/** @type {string} */ dir, /** @type {{ system: string, prompt: string }} */ q) {
  return new Promise((ok, no) => {
    const c = connect(socketPath(dir))
    c.once('error', () => no(new Error(`qatjs migrate --ai: no qatjs mcp running for ${dir}. Connect it to your agent (claude mcp add qatjs -- npx qatjs mcp), open the agent in this project, and run this again.`)))
    createInterface({ input: c }).once('line', (line) => {
      c.end()
      const r = JSON.parse(line)
      r.error ? no(new Error(r.error)) : ok(String(r.text ?? ''))
    })
    c.write(JSON.stringify({ id: 1, ...q }) + '\n')
  })
}

/** the code in the agent's answer: the last fenced block, else all of it */
const codeOf = (/** @type {string} */ text) => [...text.matchAll(/```[\w-]*\n([\s\S]*?)```/g)].at(-1)?.[1] ?? text

/**
 * @param {string} dir the migrated project
 * @param {{ yes?: boolean, log?: (s: string) => void, ask?: (q: { system: string, prompt: string }) => Promise<string>, confirm?: (diff: string) => Promise<boolean> }} [options]
 */
export async function proposeAll(dir, { yes = false, log = console.log, ask = (q) => askAgent(dir, q), confirm } = {}) {
  dir = resolve(dir)
  const rl = !yes && !confirm ? createInterface({ input: process.stdin, output: process.stdout }) : null
  const confirmIt = confirm ?? (async (/** @type {string} */ d) => yes || (log(d), /^y(es)?$/i.test((await new Promise((ok) => rl?.question('apply? [y/N] ', ok))) ?? '')))
  const system = `You convert React code to Qat (a frontend framework: components run once, signals update DOM nodes). Answer with the complete new file in one fenced code block, nothing else. Keep everything else in the file as it is. Use only what the dictionary and AGENTS.md describe.\n\n${guidance(dir)}`
  let proposed = 0
  let applied = 0
  try {
    // file by file; after each answer the file's TODOs are read again (an answer can resolve
    // several, and moves the lines of the rest); each is asked about once
    const files = [...new Set(todos(dir).map((t) => t.file))]
    /** @type {{ file: string, line: number, text: string }[]} */ const queue = []
    const asked = new Set()
    const next = (/** @type {string} */ f) => todos(dir).find((t) => t.file === f && !asked.has(f + '\0' + t.text + '\0' + t.line))
    for (const f of files) for (let t = next(f); t; t = next(f)) queue.push(t), asked.add(f + '\0' + t.text + '\0' + t.line), await handle(t)
    void queue
  } finally {
    rl?.close()
  }
  async function handle(/** @type {{ file: string, line: number, text: string }} */ t) {
    {
      const current = readFileSync(t.file, 'utf8')
      const rel = relativeURL(dir, t.file)
      const react = /island\(/.test(current) && /from "(\.[^"]+\.react\.[jt]sx)"/.exec(current)?.[1]
      const original = react && existsSync(resolve(dirname(t.file), react)) ? `\n\nThe React original it mounts (${react}):\n\`\`\`tsx\n${readFileSync(resolve(dirname(t.file), react), 'utf8')}\n\`\`\`` : ''
      const prompt = `File ${rel}, line ${t.line}: TODO:qat ${t.text}\n\nResolve this TODO (and remove its comment). The file:\n\`\`\`\n${current}\n\`\`\`${original}`
      let answer
      try {
        answer = codeOf(await ask({ system, prompt }))
      } catch (e) {
        log(String(/** @type {Error} */ (e).message))
        return
      }
      if (!answer.trim() || answer.trim() === current.trim()) return
      proposed++
      const text = answer.endsWith('\n') ? answer : answer + '\n'
      log(`\n${rel}:${t.line} — ${t.text}`)
      if (await confirmIt(diff(current, text, rel))) writeFileSync(t.file, text), applied++, log('applied')
      else log('skipped')
    }
  }
  // the result, checked
  const { checkAll } = await import('@qatjs/language')
  const errors = (await checkAll(existsSync(join(dir, 'src')) ? join(dir, 'src') : dir)).filter((d) => d.severity === 'error')
  log(`qatjs migrate --ai: ${proposed} proposed, ${applied} applied; qatjs check: ${errors.length} error${errors.length === 1 ? '' : 's'}`)
  return { proposed, applied, errors: errors.length }
}
