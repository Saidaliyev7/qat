// `npm create qatjs my-app` (= `npx create-qatjs my-app`): `qatjs init` from @qatjs/toolchain, which npm
// installs with this package — no global install. `--shell` and `--remote <name>` pass through.
import { relative, resolve } from 'node:path'
import { init } from '@qatjs/toolchain/src/init.js'

const USAGE = `usage: npm create qatjs <dir> [-- --shell | --remote <name>]
       npx create-qatjs <dir> [--shell | --remote <name>]

  a new Qat app in <dir> (empty or new), with no config file
  --shell          a federation shell (adds qat.federate.js)
  --remote <name>  a federation remote called <name> (adds qat.federate.js)`

/** the package manager that runs us (npm, pnpm, yarn, bun), from npm_config_user_agent */
export function packageManager(agent = process.env.npm_config_user_agent ?? '') {
  const name = agent.split('/')[0]
  return name === 'pnpm' || name === 'yarn' || name === 'bun' ? name : 'npm'
}

/**
 * @param {string[]} args
 * @param {{ cwd?: string, log?: (s: string) => void, error?: (s: string) => void, agent?: string }} [io]
 * @returns {number} the exit code
 */
export function main(args, { cwd = process.cwd(), log = console.log, error = console.error, agent } = {}) {
  /** @type {string | undefined} */
  let dir
  let shell = false
  /** @type {string | null} */
  let remote = null
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '-h' || a === '--help') return log(USAGE), 0
    else if (a === '--shell') shell = true
    else if (a === '--remote' || a.startsWith('--remote=')) {
      remote = a.includes('=') ? a.slice(a.indexOf('=') + 1) : (args[++i] ?? '')
      if (!remote || remote.startsWith('-')) return error('create-qatjs: --remote needs a name: --remote payments'), 1
    } else if (a.startsWith('-')) return error(`create-qatjs: unknown option ${a}\n\n${USAGE}`), 1
    else if (dir === undefined) dir = a
    else return error(`create-qatjs: one directory, got ${dir} and ${a}`), 1
  }
  if (dir === undefined) return error(`create-qatjs: which directory? npm create qatjs my-app\n\n${USAGE}`), 1
  if (shell && remote) return error('create-qatjs: --shell or --remote, not both'), 1

  const target = resolve(cwd, dir)
  try {
    init(target, { shell, remote, log: null })
  } catch (e) {
    return error(String(/** @type {Error} */ (e).message).replace(/^qatjs init:/, 'create-qatjs:')), 1
  }
  const pm = packageManager(agent)
  const at = relative(cwd, target)
  const steps = [...(at ? [`cd ${/\s/.test(at) ? JSON.stringify(at) : at}`] : []), pm === 'yarn' ? 'yarn' : `${pm} install`, pm === 'npm' || pm === 'bun' ? `${pm} run dev` : `${pm} dev`]
  log(`Qat app${shell ? ' (federation shell)' : remote ? ` (federation remote ${remote})` : ''} created in ${target}\n\nNext:\n${steps.map((s) => '  ' + s).join('\n')}\n`)
  return 0
}
