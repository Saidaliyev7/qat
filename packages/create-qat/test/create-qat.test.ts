// `npm create qatjs my-app` runs this bin (npx create-qatjs my-app): it scaffolds with qatjs init from
// its own @qatjs/toolchain dependency — the PATH below has node and nothing else, so no global qat.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'

const bin = fileURLToPath(new URL('../bin/create-qatjs.js', import.meta.url))
const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'create-qat-')))
afterAll(() => rmSync(tmp, { recursive: true, force: true }))
// only node on PATH; npm sets npm_config_user_agent when it runs an initializer
const env = (agent = 'npm/11.6.0 node/v22.20.0 darwin arm64') => ({ PATH: dirname(process.execPath), HOME: tmp, npm_config_user_agent: agent })
const run = (args: string[], agent?: string) => spawnSync(process.execPath, [bin, ...args], { cwd: tmp, env: env(agent), encoding: 'utf8' })
const pkg = (dir: string) => JSON.parse(readFileSync(join(tmp, dir, 'package.json'), 'utf8'))

describe('create-qatjs', () => {
  it('scaffolds an app with qatjs init and prints the next steps', () => {
    const out = execFileSync(process.execPath, [bin, 'my-app'], { cwd: tmp, env: env(), encoding: 'utf8' })
    for (const f of ['package.json', 'index.html', 'src/main.js', 'src/routes.js', 'src/pages/home.qx', 'src/pages/404.qx', 'src/global.css', '.gitignore'])
      expect(existsSync(join(tmp, 'my-app', f)), f).toBe(true)
    for (const f of ['qat.federate.js', 'qat.config.js', 'vite.config.js']) expect(existsSync(join(tmp, 'my-app', f)), f).toBe(false)
    expect(pkg('my-app')).toMatchObject({ name: 'my-app', private: true, type: 'module', scripts: { dev: 'qatjs dev' } })
    expect(Object.keys(pkg('my-app').devDependencies)).toEqual(['@qatjs/toolchain', 'typescript'])
    expect(out).toContain(`created in ${join(tmp, 'my-app')}`)
    expect(out).toContain('Next:\n  cd my-app\n  npm install\n  npm run dev\n')
  })

  it('passes --shell and --remote <name> through', () => {
    expect(run(['portal', '--shell']).status).toBe(0)
    expect(readFileSync(join(tmp, 'portal/qat.federate.js'), 'utf8')).toMatch(/remotes/)
    expect(Object.keys(pkg('portal').dependencies)).toContain('@qatjs/federate')
    const r = run(['--remote', 'payments', 'pay'])
    expect(r.status).toBe(0)
    expect(r.stdout).toContain('federation remote payments')
    expect(readFileSync(join(tmp, 'pay/qat.federate.js'), 'utf8')).toContain('name: "payments"')
  })

  it('passes --template <name> through — also when npm took it for its own (written before `--`)', () => {
    const r = run(['store', '--template', 'shop'])
    expect(r.status).toBe(0)
    expect(r.stdout).toContain('(the shop template)')
    expect(pkg('store').scripts.build).toBe('qatjs compress')
    expect(existsSync(join(tmp, 'store/src/stores/cart.js'))).toBe(true)
    // (`npm create qatjs back --template admin`: npm passes `back` alone, and leaves the option in the environment)
    const taken = spawnSync(process.execPath, [bin, 'back'], { cwd: tmp, env: { ...env(), npm_config_template: 'admin' }, encoding: 'utf8' })
    expect(taken.status).toBe(0)
    expect(taken.stdout).toContain('(the admin template)')
    expect(pkg('back').name).toBe('back')
    expect(run(['nope', '--template', 'blog']).stderr).toMatch(/^create-qatjs: no template "blog" \(there are /)
    expect(run(['a', '--template', 'shop', '--shell']).stderr).toContain('one of them')
  })

  it('prints the steps for the package manager that runs it', () => {
    expect(run(['p-app'], 'pnpm/11.0.9 npm/? node/v22.20.0').stdout).toContain('  cd p-app\n  pnpm install\n  pnpm dev\n')
    expect(run(['y-app'], 'yarn/4.9.0 npm/? node/v22.20.0').stdout).toContain('  cd y-app\n  yarn\n  yarn dev\n')
  })

  it('refuses a directory that is not empty, and bad arguments', () => {
    writeFileSync(join(tmp, 'my-app', 'extra.txt'), '')
    const busy = run(['my-app'])
    expect(busy.status).toBe(1)
    expect(busy.stderr).toMatch(/^create-qatjs: .*my-app is not empty/)
    expect(run([]).stderr).toContain('which directory?')
    expect(run(['a', '--shell', '--remote', 'x']).stderr).toContain('not both')
    expect(run(['a', '--remote']).stderr).toContain('--remote needs a name')
    expect(run(['a', '--bogus']).status).toBe(1)
    expect(existsSync(join(tmp, 'a'))).toBe(false)
    expect(run(['--help']).stdout).toContain('usage: npm create qatjs <dir>')
  })
})
