// The CLI's arguments: per-command options, the directory never taken for a value (or a value for
// the directory), repeatable options, `--name=value`, and errors for what a command does not take.
import { execFileSync } from 'node:child_process'
import { existsSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseArgs } from '../src/cli.js'

const cwd = process.cwd()

describe('parseArgs', () => {
  it('the directory is the positional argument, wherever the flags are', () => {
    for (const args of [['init', 'my-app', '--shell'], ['init', '--shell', 'my-app']]) {
      const a = parseArgs(args)
      expect([a.dir, a.flag('--shell'), a.error]).toEqual([resolve('my-app'), true, null])
    }
    expect(parseArgs(['dev']).dir).toBe(cwd)
  })

  it('--shell takes a value for dev and is a switch for init', () => {
    const d = parseArgs(['dev', 'payments', '--shell', 'https://portal.example', '--token', 't'])
    expect([d.dir, d.opt('--shell'), d.opt('--token')]).toEqual([resolve('payments'), 'https://portal.example', 't'])
    const i = parseArgs(['init', '--remote', 'payments', 'pay-app'])
    expect([i.dir, i.opt('--remote')]).toEqual([resolve('pay-app'), 'payments'])
  })

  it('check --json takes an optional inline version: --json=0 (the v0 array) or --json=1', () => {
    expect([parseArgs(['check', '--json']).flag('--json'), parseArgs(['check', '--json']).opt('--json')]).toEqual([true, undefined])
    const z = parseArgs(['check', 'app', '--json=0'])
    expect([z.dir, z.flag('--json'), z.opt('--json'), z.error]).toEqual([resolve('app'), true, '0', null])
    expect(parseArgs(['check', '--json=1']).opt('--json')).toBe('1')
    expect(parseArgs(['check', '--json=v0']).error).toBe('--json=v0: --json takes --json=0 or --json=1')
    // (a separate word is the directory, never the flag's value)
    expect(parseArgs(['check', '--json', '0']).dir).toBe(resolve('0'))
  })

  it('repeatable options, and --name=value', () => {
    const a = parseArgs(['dev', '--proxy', '/api=http://localhost:3000', '--proxy=/ws=http://localhost:3001', '--remote', 'a=http://x', '--remote', 'b=http://y'])
    expect(a.all('--proxy')).toEqual(['/api=http://localhost:3000', '/ws=http://localhost:3001'])
    expect(a.all('--remote')).toEqual(['a=http://x', 'b=http://y'])
  })

  it('--sourcemap takes `hidden` only, so the directory after it stays the directory', () => {
    const plain = parseArgs(['compress', '--sourcemap', 'shop'])
    expect([plain.flag('--sourcemap'), plain.opt('--sourcemap'), plain.dir]).toEqual([true, undefined, resolve('shop')])
    const hidden = parseArgs(['compress', 'shop', '--sourcemap', 'hidden'])
    expect([hidden.opt('--sourcemap'), hidden.dir]).toEqual(['hidden', resolve('shop')])
    expect(parseArgs(['compress', '--sourcemap=hidden']).opt('--sourcemap')).toBe('hidden')
  })

  it('errors: an option the command does not take, a missing value, two directories', () => {
    expect(parseArgs(['compress', '--port', '3000']).error).toBe('qatjs compress: unknown option --port')
    expect(parseArgs(['dev', '--port']).error).toBe('--port needs a value')
    expect(parseArgs(['dev', '--mode', '--no-hmr']).error).toBe('--mode needs a value')
    expect(parseArgs(['preview', 'a', 'b']).error).toBe('qatjs preview: one directory, got a b')
  })
})

describe('the binary', () => {
  const bin = join(cwd, 'packages/toolchain/bin/qatjs.js')
  it('qatjs init --shell <dir> creates <dir>, a shell', () => {
    const dir = join(cwd, 'packages/toolchain/test/.out/args-shell')
    rmSync(dir, { recursive: true, force: true })
    execFileSync(process.execPath, [bin, 'init', '--shell', dir], { encoding: 'utf8' })
    expect(existsSync(join(dir, 'qat.federate.js'))).toBe(true)
    expect(existsSync(join(cwd, '--shell'))).toBe(false)
  })
  it('an unknown option exits 2 with the message', () => {
    try {
      execFileSync(process.execPath, [bin, 'preview', '--prot', '4000'], { encoding: 'utf8', stdio: 'pipe' })
      throw new Error('did not fail')
    } catch (e: any) {
      expect(e.status).toBe(2)
      expect(String(e.stderr)).toContain('qatjs preview: unknown option --prot')
    }
  })
})

// `qatjs <command> --help` (D375): it said "unknown option --help", exit 2
describe('qatjs <command> --help', () => {
  it('each command’s own usage, every form of it; the whole usage for a name that is no command', async () => {
    const { usageOf } = await import('../src/cli.js')
    expect(usageOf('dev')).toMatch(/^usage: qatjs dev\n\n {2}dev \[dir\] \[--port 5173\]/)
    expect(usageOf('dev')).not.toContain('\n  compress ')
    expect(usageOf('migrate')!.match(/^ {2}migrate /gm)).toHaveLength(3)
    expect(usageOf('federate')).toContain('federate check --shell')
    expect(usageOf('nope')).toBeNull()
    for (const cmd of ['dev', 'compress', 'check', 'init', 'test', 'federate', 'preview', 'add', 'migrate', 'replay', 'repro', 'upgrade', 'env', 'graph', 'budget', 'explain', 'i18n', 'api', 'dts', 'compare', 'verify']) expect(usageOf(cmd), cmd).toContain(`  ${cmd}`)
  })
  it('exit 0 for a command, with -h too, and nothing is run', async () => {
    const { main } = await import('../src/cli.js')
    const said: string[] = []
    const log = console.log
    console.log = (s: string) => void said.push(s)
    try {
      expect(await main(['dev', '--help'])).toBe(0)
      expect(await main(['compress', 'some/dir', '-h'])).toBe(0)
      expect(await main(['nope', '--help'])).toBe(1)
    } finally {
      console.log = log
    }
    expect(said[0]).toContain('usage: qatjs dev')
    expect(said[1]).toContain('usage: qatjs compress')
    expect(said[2]).toContain('usage: qatjs <command>')
  })
})
