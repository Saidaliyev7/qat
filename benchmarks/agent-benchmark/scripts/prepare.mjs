// A run folder for one task in one framework: the template, the task as TASK.md, and the shared
// node_modules. Outside the repository, so the hidden tests are out of reach.
import { cpSync, existsSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const BENCH = join(import.meta.dirname, '..')
const HOW = {
  react: (api, dev) => `This is a React app (Vite). Start the API with \`node ../api.mjs ${api}\`, then the dev server with \`API_URL=http://localhost:${api} npx vite --port ${dev}\`; \`npx vite build\` checks the build. Put your code in \`src/\`.`,
  qat: (api, dev) => `This is a Qat app. Start the API with \`node ../api.mjs ${api}\`, then the dev server with \`npx qatjs dev --port ${dev} --proxy /api=http://localhost:${api}\`; \`npx qatjs check --json\` prints diagnostics and \`npx qatjs compress\` checks the build. Put your code in \`src/\`.`,
}

/**
 * @param {string} task the task id
 * @param {'react' | 'qat'} fw
 * @param {string} dir the run folder (replaced)
 * @param {{ agentsMd?: boolean, ports?: { api: number, dev: number } }} [options] `agentsMd: false`: Qat
 *   without AGENTS.md / CLAUDE.md (the ablation); `ports`: the ones TASK.md names (runs side by side)
 */
export function prepare(task, fw, dir, { agentsMd = true, ports = { api: 4900, dev: 5173 } } = {}) {
  rmSync(dir, { recursive: true, force: true })
  cpSync(join(BENCH, 'templates', fw), dir, { recursive: true })
  if (!agentsMd) for (const f of ['AGENTS.md', 'CLAUDE.md']) rmSync(join(dir, f), { force: true })
  symlinkSync(join(BENCH, 'node_modules'), join(dir, 'node_modules'), 'dir')
  const text = readFileSync(join(BENCH, 'tasks', task, 'task.md'), 'utf8')
  writeFileSync(join(dir, 'TASK.md'), `${text.trim()}\n\n---\n\n${HOW[fw](ports.api, ports.dev)}\nThe task is judged by tests you cannot see: follow the element contract (data-testid, roles, routes) exactly.\n`)
  // the API, next to the folder (so `node ../api.mjs` works from inside it)
  const api = join(dir, '..', 'api.mjs')
  if (!existsSync(api)) writeFileSync(api, `import { startAPI } from ${JSON.stringify(join(BENCH, 'api/server.mjs'))}\nstartAPI(Number(process.argv[2] ?? 4900)).then((s) => console.log('api on http://localhost:' + s.port))\n`)
  return dir
}
