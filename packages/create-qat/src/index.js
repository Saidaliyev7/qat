// `npm create qatjs my-app` (= `npx create-qatjs my-app`): `qatjs init` from @qatjs/toolchain, which npm
// installs with this package — no global install. `--template <name>`, `--shell` and
// `--remote <name>` pass through. npm takes an option written before `--` for its own
// (`npm create qatjs my-app --template shop` gave the default app, and said nothing): it leaves it
// in the environment (`npm_config_template`), which is read here.
import { relative, resolve } from 'node:path'
import { init } from '@qatjs/toolchain/src/init.js'

const USAGE = `usage: npm create qatjs <dir> [-- --template <name> | --shell | --remote <name>]
       npx create-qatjs <dir> [--template <name> | --shell | --remote <name>]

  a new Qat app in <dir> (empty or new), with no config file
  --template <name>  a whole app to start from: admin, shop or docs
  --shell            a federation shell (adds qat.federate.js)
  --remote <name>    a federation remote called <name> (adds qat.federate.js)
  -h, --help         this text (through npm: npm create qatjs -- --help)`

/** the package manager that runs us (npm, pnpm, yarn, bun), from npm_config_user_agent */
export function packageManager(agent = process.env.npm_config_user_agent ?? '') {
  const name = agent.split('/')[0]
  return name === 'pnpm' || name === 'yarn' || name === 'bun' ? name : 'npm'
}

/**
 * @param {string[]} args
 * @param {{ cwd?: string, log?: (s: string) => void, error?: (s: string) => void, agent?: string, env?: Record<string, string | undefined> }} [io]
 * @returns {number | Promise<number>} the exit code (a promise of it with a template: its files are copied)
 */
export function main(args, { cwd = process.cwd(), log = console.log, error = console.error, agent, env = process.env } = {}) {
  /** @type {string | undefined} */
  let dir
  let shell = false
  /** @type {string | null} */
  let remote = null
  /** @type {string | null} */
  let template = null
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '-h' || a === '--help') return log(USAGE), 0
    else if (a === '--shell') shell = true
    else if (a === '--remote' || a.startsWith('--remote=')) {
      remote = a.includes('=') ? a.slice(a.indexOf('=') + 1) : (args[++i] ?? '')
      if (!remote || remote.startsWith('-')) return error('create-qatjs: --remote needs a name: --remote payments'), 1
    } else if (a === '--template' || a.startsWith('--template=')) {
      template = a.includes('=') ? a.slice(a.indexOf('=') + 1) : (args[++i] ?? '')
      if (!template || template.startsWith('-')) return error('create-qatjs: --template needs a name: --template shop (admin, shop or docs)'), 1
    } else if (a.startsWith('-')) return error(`create-qatjs: unknown option ${a}\n\n${USAGE}`), 1
    else if (dir === undefined) dir = a
    else return error(`create-qatjs: one directory, got ${dir} and ${a}`), 1
  }
  // (what npm took for its own, written before `--`: `true` for a flag, the value for an option)
  const taken = (/** @type {string} */ k) => (env['npm_config_' + k] && env['npm_config_' + k] !== 'false' ? String(env['npm_config_' + k]) : '')
  if (!template && taken('template') && taken('template') !== 'true') template = taken('template')
  if (!shell && taken('shell') === 'true') shell = true
  if (!remote && taken('remote') && taken('remote') !== 'true') remote = taken('remote')
  if (dir === undefined) return error(`create-qatjs: which directory? npm create qatjs my-app\n\n${USAGE}`), 1
  if (template && (shell || remote)) return error('create-qatjs: --template, --shell or --remote: one of them'), 1
  if (shell && remote) return error('create-qatjs: --shell or --remote, not both'), 1

  const target = resolve(cwd, dir)
  const failed = (/** @type {unknown} */ e) => (error(String(/** @type {Error} */ (e).message).replace(/^qatjs init:/, 'create-qatjs:')), 1)
  const done = () => {
    const pm = packageManager(agent)
    const at = relative(cwd, target)
    const steps = [...(at ? [`cd ${/\s/.test(at) ? JSON.stringify(at) : at}`] : []), pm === 'yarn' ? 'yarn' : `${pm} install`, pm === 'npm' || pm === 'bun' ? `${pm} run dev` : `${pm} dev`]
    log(`Qat app${template ? ` (the ${template} template)` : shell ? ' (federation shell)' : remote ? ` (federation remote ${remote})` : ''} created in ${target}\n\nNext:\n${steps.map((s) => '  ' + s).join('\n')}\n`)
    return 0
  }
  try {
    const made = init(target, { shell, remote, template, log: null })
    // (a template: its components are copied in, a promise of the files)
    if (made instanceof Promise) return made.then(done, failed)
  } catch (e) {
    return failed(e)
  }
  return done()
}
