// Every `qat …` command in the toolchain docs (```sh blocks of dev.md, compress.md, migrate.md,
// federation.md) runs, with the real CLI, in the directory the page assumes. `cd` lines move
// along; long-running commands (dev, preview) must start serving, then are stopped. Other lines
// (npm install, pnpm e2e) are not commands of qat and are skipped.
import { execFileSync, spawn } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { get as httpsGet } from 'node:https'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const repo = process.cwd()
const bin = join(repo, 'packages/toolchain/bin/qatjs.js')
const out = join(repo, 'packages/toolchain/test/.out/docs')
const env: Record<string, string | undefined> = { ...process.env, QAT_NO_OPEN: '1', PORTAL_OVERRIDE_TOKEN: 'docs-token' }

/** the page → where its commands run (`fresh`: set up again before each command) */
const PAGES: Record<string, { cwd: string; setup?: () => void; fresh?: boolean; cleanup?: () => void }> = {
  'docs/dev.md': { cwd: join(out, 'dev'), setup: () => (rmSync(join(out, 'dev'), { recursive: true, force: true }), mkdirSync(join(out, 'dev'), { recursive: true })) },
  'docs/compress.md': { cwd: join(repo, 'examples/shop'), cleanup: () => rmSync(join(repo, 'examples/shop/build'), { recursive: true, force: true }) },
  'docs/migrate.md': {
    cwd: join(out, 'migrate'),
    fresh: true,
    setup: () => (rmSync(join(out, 'migrate'), { recursive: true, force: true }), cpSync(join(repo, 'examples/migrate/react-checkout'), join(out, 'migrate/react-checkout'), { recursive: true }), cpSync(join(repo, 'examples/migrate/webpack-dashboard'), join(out, 'migrate/webpack-dashboard'), { recursive: true }), cpSync(join(repo, 'packages/toolchain/test/fixtures/angular-app'), join(out, 'migrate/my-angular-app'), { recursive: true })),
  },
  'docs/federation.md': { cwd: join(repo, 'examples/federation') },
}

/** split a command line like a shell would (quotes, $VARS) */
const argv = (line: string) =>
  [...line.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => (m[1] ?? m[2] ?? m[3]).replace(/\$(\w+)/g, (_, v) => env[v] ?? ''))

function serve(args: string[], cwd: string) {
  return new Promise<string>((done, fail) => {
    const p = spawn(process.execPath, [bin, ...args], { cwd, env })
    let text = ''
    const timer = setTimeout(() => (p.kill(), fail(new Error(`no server after 20 s: qat ${args.join(' ')}\n${text}`))), 20_000)
    const on = async (d: Buffer) => {
      text += d
      const m = /on (https?:\/\/localhost:\d+)/.exec(text)
      if (!m || (args.includes('--shell') && !/^shell with /m.test(text))) return
      p.stdout.off('data', on)
      clearTimeout(timer)
      try {
        const url = m[1] + (args.includes('--shell') ? '/qat.json' : '/')
        // (--https: the dev certificate is self-signed)
        const status = url.startsWith('https:') ? await new Promise<number>((ok, no) => httpsGet(url, { rejectUnauthorized: false }, (r) => (r.resume(), ok(r.statusCode ?? 0))).on('error', no)) : (await fetch(url)).status
        expect(status).toBeLessThan(500)
        done(text)
      } catch (e) {
        fail(e)
      } finally {
        p.kill()
        await new Promise((r) => p.once('exit', r))
      }
    }
    p.stdout.on('data', on)
    p.stderr.on('data', (d) => (text += d))
    p.once('exit', (code) => code && code !== 0 && fail(new Error(`qat ${args.join(' ')} exited ${code}\n${text}`)))
  })
}

for (const [page, where] of Object.entries(PAGES)) {
  const md = readFileSync(join(repo, page), 'utf8')
  const lines = [...md.matchAll(/```sh\n([\s\S]*?)```/g)].flatMap((m) => m[1].split('\n')).map((l) => l.trim()).filter(Boolean)
  describe(page, () => {
    let cwd = where.cwd
    /** @type {Map<string, string>} the docs' port → the one the system picked */
    const picked = new Map<string, string>()
    it('has commands', () => expect(lines.filter((l) => l.startsWith('qatjs ')).length).toBeGreaterThan(0))
    where.setup?.()
    for (const line of lines) {
      if (line.startsWith('cd ')) {
        it(line, () => {
          cwd = resolve(cwd, line.slice(3))
          expect(existsSync(cwd)).toBe(true)
        })
        continue
      }
      if (!line.startsWith('qatjs ')) continue
      const written = argv(line).slice(1)
      it(line, async () => {
        if (where.fresh) where.setup?.()
        // (a port the docs name is a port the system picks; a later command's URL on it follows)
        const args = written.map((a, i) => (written[i - 1] === '--port' ? '0' : a.replace(/localhost:(\d+)/g, (m, p) => `localhost:${picked.get(p) ?? p}`)))
        if (args[0] === 'dev' || args[0] === 'preview') {
          // (on a port the system picks: a leftover server never blocks the suite — the command as
          // the docs write it, with --port 0)
          const text = await serve(args.includes('--port') ? args : [...args, '--port', '0'], cwd)
          const docs = written[written.indexOf('--port') + 1]
          const on = /on https?:\/\/localhost:(\d+)/.exec(text)?.[1]
          if (written.includes('--port') && on) picked.set(docs, on)
          if (args.includes('--shell')) expect(text).toContain('?__qat_override=docs-token&__qat_remote=payments')
          return
        }
        // (exits 0, or execFileSync throws with its output)
        execFileSync(process.execPath, [bin, ...args], { cwd, env, encoding: 'utf8' })
      }, 60_000)
    }
    if (where.cleanup) it('(clean up)', () => where.cleanup!())
  })
}
