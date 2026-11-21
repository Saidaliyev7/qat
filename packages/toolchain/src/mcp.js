// `qatjs mcp` (additions §6.1): a Model Context Protocol server on stdio, so an agent (Claude Code,
// Cursor, …) can call Qat's own commands — check, compile, explain, migrate --audit — and search
// the docs. Stateless: each call reads the files as they are. While it runs it also listens on a
// local socket, through which `qatjs migrate --ai` asks the connected agent for proposals (MCP
// sampling) without being its server itself. JSON-RPC 2.0, one message per line (the MCP stdio
// transport); no SDK.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { dirname, join, posix, relative, resolve, win32 } from 'node:path'
import { createInterface } from 'node:readline'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { relativeURL } from './paths.js'

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
const here = import.meta.dirname

/** a Unix socket path longer than this does not fit `sun_path` (104 bytes on macOS, 108 on Linux) */
const SOCKET_MAX = 100

/**
 * Where `qatjs migrate --ai` finds a running `qatjs mcp` for a project: a named pipe on Windows, else
 * node_modules/.qat/mcp.sock — or, in a project too deep for that path to fit a socket address, a
 * socket in the temp directory named after the project's path (Node 24 refuses a path that does not
 * fit; Node 22 cut it short, so a second server found the first one's leftover and failed).
 * @param {string} root
 * @param {{ platform?: string, tmp?: string }} [options]
 */
export function socketPath(root, { platform = process.platform, tmp = tmpdir() } = {}) {
  // (the given platform's paths, not the host's: what a test on one OS says of another)
  const p = platform === 'win32' ? win32 : posix
  const id = createHash('sha256').update(p.resolve(root)).digest('hex').slice(0, 16)
  if (platform === 'win32') return `\\\\.\\pipe\\qat-mcp-${id}`
  const inProject = p.join(p.resolve(root), 'node_modules/.qat/mcp.sock')
  return Buffer.byteLength(inProject) <= SOCKET_MAX ? inProject : p.join(tmp, `qat-mcp-${id}.sock`)
}

/** the docs (in the repository, or shipped with the package) as sections: page, heading, text */
function docSections() {
  const dir = [join(here, '../docs'), join(here, '../../../docs')].find((d) => existsSync(join(d, 'README.md')))
  if (!dir) return []
  const out = []
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.md'))) {
    let heading = f
    let text = []
    for (const line of readFileSync(join(dir, f), 'utf8').split('\n')) {
      if (/^#{1,3} /.test(line)) (text.length && out.push({ page: f, heading, text: text.join('\n') }), (heading = line.replace(/^#+ /, '')), (text = []))
      else text.push(line)
    }
    if (text.length) out.push({ page: f, heading, text: text.join('\n') })
  }
  return out
}

/** sections ranked by how many of the query's words they contain (headings count double) */
export function searchDocs(/** @type {string} */ query, limit = 5) {
  const words = query.toLowerCase().split(/[^\p{L}\p{N}:_$-]+/u).filter((w) => w.length > 1)
  const sections = docSections().map((s) => ({ ...s, body: s.text.toLowerCase(), head: s.heading.toLowerCase() }))
  // (a word counts by how rare it is: "useState state" asks for useState, which a few sections
  // have, more than for state, which most do; ties go by page, not by the file system's order — 14)
  const weight = Object.fromEntries(words.map((w) => [w, Math.log((sections.length + 1) / (1 + sections.filter((s) => s.body.includes(w) || s.head.includes(w)).length))]))
  // (and how often, saturating: a long section saying "state" forty times is not forty times the answer)
  const tf = (/** @type {number} */ n) => (n * 2.2) / (n + 1.2)
  const scored = sections.map(({ body, head, ...s }) => ({ ...s, body, score: words.reduce((n, w) => n + weight[w] * tf(body.split(w).length - 1 + 2 * (head.split(w).length - 1)), 0) }))
  // (the excerpt starts at the line that has the query's rarest word, not at the section's top: a long
  // section's match may come past what is shown, 14 D)
  const excerpt = (/** @type {string} */ text, /** @type {string} */ body) => {
    const rare = words.filter((w) => body.includes(w)).sort((a, b) => weight[b] - weight[a])[0]
    const at = rare ? body.indexOf(rare) : 0
    const from = at < 1200 ? 0 : body.lastIndexOf('\n', at) + 1
    return text.slice(from).trim().slice(0, 1500)
  }
  return scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || a.page.localeCompare(b.page) || a.heading.localeCompare(b.heading))
    .slice(0, limit)
    .map(({ page, heading, text, body }) => ({ page, heading, text: excerpt(text, body) }))
}

const TOOLS = [
  { name: 'check', description: 'qatjs check: compiler and TypeScript diagnostics for the project ({ file, line, col, code, severity, message, fix? }).', inputSchema: { type: 'object', properties: { dir: { type: 'string', description: 'project directory (default: the server’s)' }, types: { type: 'boolean', description: 'include TypeScript (default true)' } } } },
  { name: 'compile', description: 'Compile one .qx/.tsx file (or a source string) to the JavaScript Qat emits, with diagnostics and the source map.', inputSchema: { type: 'object', properties: { file: { type: 'string' }, source: { type: 'string' }, filename: { type: 'string', description: 'with source: its name (default input.qx)' } } } },
  { name: 'explain', description: 'qatjs explain: a component’s reactive graph — each state, derived, load and prop, and what reads it (DOM positions, derived values, effects, child props).', inputSchema: { type: 'object', properties: { file: { type: 'string' }, component: { type: 'string' } }, required: ['file'] } },
  { name: 'migrate_audit', description: 'qatjs migrate --audit: each dependency of a React app classified (works as is, replaced by, keep via bridge-react, no equivalent).', inputSchema: { type: 'object', properties: { dir: { type: 'string' } } } },
  { name: 'docs_search', description: 'Search the Qat documentation (the React → Qat dictionary, the language, the toolchain). Returns matching sections.', inputSchema: { type: 'object', properties: { query: { type: 'string' }, limit: { type: 'number' } }, required: ['query'] } },
]

/** run one tool: its result as JSON-able data (throws: an error result) */
async function call(/** @type {string} */ root, /** @type {string} */ name, /** @type {any} */ args = {}) {
  // (a tool reads the project it serves: a path that leaves it — `../../…`, an absolute one — is
  // refused, and a path that is not there is said, not reported as a clean project, D344)
  const at = (/** @type {string | undefined} */ p, /** @type {string} */ what = 'dir') => {
    if (p !== undefined && typeof p !== 'string') throw new Error(`${name}: \`${what}\` is a path, a string`)
    const full = resolve(root, p ?? '.')
    const rel = relative(root, full)
    if (rel.startsWith('..') || resolve(root, rel) !== full) throw new Error(`${name}: ${p} is outside the project (${root})`)
    if (!existsSync(full)) throw new Error(`${name}: no ${p} in the project (${root})`)
    return full
  }
  if (name === 'check') {
    const { check, toJSON } = await import('@qatjs/compiler')
    const dir = at(args.dir)
    const lint = (() => {
      try {
        return JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).qat?.lint
      } catch {}
    })()
    let ds
    const mode = (await import('./server-build.js')).defaultMode() // (QAT_MODE, as `qatjs check` reads it)
    if (args.types === false) {
      ds = check(Object.fromEntries(listSources(dir).map((f) => [relativeURL(dir, f), readFileSync(f, 'utf8')])), { lint, mode })
    } else {
      const { checkAll } = await import('@qatjs/language')
      ds = await checkAll(dir, { lint, mode })
    }
    const { checkFederationEnv } = await import('./federation.js')
    return [...ds, ...(await checkFederationEnv(dir))].map(toJSON)
  }
  if (name === 'compile') {
    const { compile } = await import('@qatjs/compiler')
    if (args.file === undefined && typeof args.source !== 'string') throw new Error('compile: give `file` (a path in the project) or `source` (the text to compile)')
    const filename = args.file !== undefined ? relativeURL(root, at(args.file, 'file')) : (args.filename ?? 'input.qx')
    const source = args.source ?? readFileSync(at(args.file, 'file'), 'utf8')
    const r = compile(source, { filename })
    return { code: r.code, diagnostics: r.diagnostics, map: r.map }
  }
  if (name === 'explain') {
    const { explainFile, formatExplain } = await import('./explain.js')
    if (args.file === undefined) throw new Error('explain: give `file`, a .qx or .tsx file of the project')
    at(args.file, 'file')
    const graph = explainFile(args.file, { component: args.component ?? null, root })
    return { text: formatExplain(graph, args.file), graph }
  }
  if (name === 'migrate_audit') {
    const { audit } = await import('./migrate.js')
    return audit(at(args.dir))
  }
  if (name === 'docs_search') return searchDocs(String(args.query ?? ''), Math.min(20, Math.max(1, Math.trunc(Number(args.limit ?? 5)) || 5)))
  throw new Error(`unknown tool ${name}`)
}

/** .qx/.tsx/.jsx sources under `dir` (no node_modules, dist) */
function listSources(/** @type {string} */ dir, /** @type {string[]} */ out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) !/^(node_modules|dist|\.git)$/.test(e.name) && listSources(p, out)
    else if (/\.(qx|tsx|jsx)$/.test(e.name)) out.push(p)
  }
  return out
}

/**
 * Serve MCP on `input`/`output` (stdio by default). Returns the server: `close()`, and
 * `sample(prompt)` to ask the connected agent (the socket uses it).
 * @param {{ root?: string, input?: NodeJS.ReadableStream, output?: NodeJS.WritableStream, socket?: boolean }} [options]
 */
export async function serveMCP({ root = process.cwd(), input = process.stdin, output = process.stdout, socket = true } = {}) {
  root = resolve(root)
  let id = 0
  /** @type {Map<number | string, (m: any) => void>} */
  const waiting = new Map()
  /** @type {any} */
  let client = {}
  const send = (/** @type {object} */ m) => output.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n')
  /** a request to the client (sampling, elicitation) */
  const request = (/** @type {string} */ method, /** @type {object} */ params) =>
    new Promise((ok, no) => {
      const n = `qat-${++id}`
      waiting.set(n, (m) => (m.error ? no(new Error(m.error.message)) : ok(m.result)))
      send({ id: n, method, params })
    })
  /** ask the agent: the text of its answer */
  const sample = async (/** @type {string} */ system, /** @type {string} */ prompt, maxTokens = 4000) => {
    if (!client.capabilities?.sampling) throw new Error('the connected MCP client does not support sampling: qatjs migrate --ai needs an agent that does (Claude Code, Cursor, …)')
    const r = /** @type {any} */ (await request('sampling/createMessage', { messages: [{ role: 'user', content: { type: 'text', text: prompt } }], systemPrompt: system, maxTokens, includeContext: 'none' }))
    return r?.content?.type === 'text' ? r.content.text : String(r?.content?.text ?? '')
  }
  const lines = createInterface({ input })
  lines.on('line', async (line) => {
    if (!line.trim()) return
    let m
    try {
      m = JSON.parse(line)
    } catch {
      return send({ id: null, error: { code: -32700, message: 'parse error' } })
    }
    // (JSON that is no message — `null`, a number, a list — is answered; `null` threw here, in a
    // listener nothing catches, and the server was gone)
    if (!m || typeof m !== 'object' || Array.isArray(m)) return send({ id: null, error: { code: -32600, message: 'invalid request: a JSON-RPC message is an object' } })
    if (m.id !== undefined && !m.method) return waiting.get(m.id)?.(m), waiting.delete(m.id)
    const reply = (/** @type {any} */ result) => m.id !== undefined && send({ id: m.id, result })
    const fail = (/** @type {number} */ code, /** @type {string} */ message) => m.id !== undefined && send({ id: m.id, error: { code, message } })
    if (m.method === 'initialize') {
      client = m.params ?? {}
      const v = VERSIONS.includes(client.protocolVersion) ? client.protocolVersion : VERSIONS[0]
      return reply({ protocolVersion: v, capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'qat', version: JSON.parse(readFileSync(join(here, '../package.json'), 'utf8')).version }, instructions: 'Qat’s own tools: check (diagnostics with fix-its), compile, explain (reactive graph), migrate_audit, docs_search. Run check after editing .qx/.tsx files.' })
    }
    if (m.method === 'ping') return reply({})
    if (m.method === 'tools/list') return reply({ tools: TOOLS })
    if (m.method === 'tools/call') {
      try {
        const data = /** @type {any} */ (await call(root, m.params?.name, m.params?.arguments))
        // (explain: its text for reading, the graph as structured content)
        const text = m.params?.name === 'explain' ? data.text : JSON.stringify(data, null, 2)
        return reply({ content: [{ type: 'text', text }], structuredContent: Array.isArray(data) ? { items: data } : data })
      } catch (e) {
        return reply({ content: [{ type: 'text', text: String(/** @type {Error} */ (e).message ?? e) }], isError: true })
      }
    }
    if (m.method?.startsWith('notifications/')) return
    fail(-32601, `method not found: ${m.method}`)
  })
  // the local socket for `qatjs migrate --ai`: one JSON request per line, { system, prompt } → { text } | { error }
  /** @type {import('node:net').Server | null} */
  let sock = null
  if (socket) {
    const path = socketPath(root)
    if (process.platform !== 'win32') mkdirSync(dirname(path), { recursive: true }), rmSync(path, { force: true })
    sock = createServer((c) => {
      createInterface({ input: c }).on('line', async (line) => {
        try {
          const q = JSON.parse(line)
          c.write(JSON.stringify({ id: q.id, text: await sample(q.system, q.prompt, q.maxTokens) }) + '\n')
        } catch (e) {
          c.write(JSON.stringify({ error: String(/** @type {Error} */ (e).message ?? e) }) + '\n')
        }
      })
    })
    const server = sock
    await new Promise((ok, fail) => server.once('error', fail).listen(path, () => ok(null)))
    sock.unref()
  }
  return {
    sample,
    /** settles when the client is gone (its end of the input closed) */
    closed: new Promise((ok) => lines.once('close', () => ok(null))),
    close: () => (lines.close(), sock?.close(), process.platform !== 'win32' && rmSync(socketPath(root), { force: true })),
  }
}
