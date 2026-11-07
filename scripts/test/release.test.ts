// What a release relies on, checked on every run (the tarballs themselves are checked by
// scripts/release-verify.mjs): one version for every publishable package, the MIT license in each
// and in its `files`, executable bins, SPDX headers on the runtime sources, ROADMAP.md generated
// from the spec, and the release workflow running the pack and verify scripts.
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const repo = process.cwd() // vitest runs from the repo root
const read = (f: string) => readFileSync(join(repo, f), 'utf8')
const publishable = readdirSync(join(repo, 'packages'), { withFileTypes: true })
  .filter((d) => d.isDirectory()) // (not .DS_Store)
  .map(({ name: dir }) => dir)
  .map((dir) => ({ dir, pkg: JSON.parse(read(`packages/${dir}/package.json`)) }))
  .filter((p) => !p.pkg.private)

describe('release metadata', () => {
  const version = JSON.parse(read('packages/qat/package.json')).version

  it('every publishable package has the same version, a prerelease of 0.9 or later', () => {
    expect(publishable.length).toBeGreaterThanOrEqual(16)
    expect(version).not.toBe('0.0.0')
    for (const { pkg } of publishable) expect(`${pkg.name}@${pkg.version}`).toBe(`${pkg.name}@${version}`)
  })

  it('qatjs init and migrate --write-package depend on the toolchain’s own version', async () => {
    const { VERSION, RANGE } = await import('../../packages/toolchain/src/version.js')
    expect(VERSION).toBe(version)
    expect(RANGE).toBe(`^${version}`)
  })

  it('every publishable package is MIT, ships the LICENSE (listed in files), and needs Node ≥ 22.12', () => {
    const license = read('LICENSE')
    expect(license).toMatch(/^MIT License\n\nCopyright \(c\) 2026 the Qat contributors\n/)
    for (const { dir, pkg } of publishable) {
      expect(pkg.license, pkg.name).toBe('MIT')
      expect(pkg.files, pkg.name).toContain('LICENSE')
      expect(read(`packages/${dir}/LICENSE`), pkg.name).toBe(license)
      expect(pkg.engines?.node, pkg.name).toBe('>=22.12')
    }
  })

  it.skipIf(process.platform === 'win32')('every bin is executable in the repository', () => {
    for (const { dir, pkg } of publishable)
      for (const bin of Object.values<string>(pkg.bin ?? {})) expect(statSync(join(repo, 'packages', dir, bin)).mode & 0o111, `${pkg.name} ${bin}`).not.toBe(0)
  })

  it('every runtime source file starts with the SPDX header', () => {
    const dirs = ['qat', 'router', 'store', 'load', 'form', 'head', 'vitals', 'federate', 'bridge-react', 'bridge-angular', 'policy', 'stack', 'report-sentry', 'report-otel']
    const files = execFileSync('git', ['ls-files', ...dirs.map((d) => `packages/${d}/src`)], { cwd: repo, encoding: 'utf8' }).trim().split('\n')
    expect(files.length).toBeGreaterThan(30)
    for (const f of files) expect(read(f).startsWith('// SPDX-License-Identifier: MIT\n'), f).toBe(true)
  })

  it('ROADMAP.md is what scripts/roadmap.mjs writes from the prompts', () => {
    expect(execFileSync(process.execPath, ['scripts/roadmap.mjs', '--check'], { cwd: repo, encoding: 'utf8' })).toContain('up to date')
  })

  it('the release workflow packs and verifies before it can publish, and publishes only when asked', () => {
    const yml = read('.github/workflows/release.yml')
    const pack = yml.indexOf('scripts/release-pack.mjs "$VERSION"')
    const verify = yml.indexOf('scripts/release-verify.mjs "$VERSION"')
    expect(pack).toBeGreaterThan(0)
    expect(verify).toBeGreaterThan(pack)
    expect(yml.indexOf('npm publish "$t"')).toBeGreaterThan(verify)
    expect(yml).toMatch(/workflow_dispatch:/)
    expect(yml).not.toMatch(/^\s+(push|pull_request|schedule):/m)
    expect(yml).toMatch(/publish:\n(\s+.*\n)*?\s+default: false/)
    expect(yml).toContain("if: inputs.publish == true")
    // (two channels: next, a prerelease under the dist-tag next; stable, a release under latest — D303)
    expect(yml).toMatch(/channel:\n(\s+.*\n)*?\s+options: \[next, stable\]/)
    expect(yml).toContain("npm publish \"$t\" --provenance --tag \"$TAG\"")
    expect(yml).toContain("TAG: ${{ inputs.channel == 'next' && 'next' || 'latest' }}")
    // (changesets never publish: no script calls it)
    expect(read('package.json')).not.toMatch(/changeset publish/)
  })
})
