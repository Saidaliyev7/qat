// `qatjs dev` and a package that is CommonJS in one entry and ESM in another (D375). A package
// with any CommonJS entry had every entry wrapped as CommonJS: `export const { Observable, … } =
// m`, with `m` the module's default — which an ESM entry has none of, so the page failed at
// load with "Cannot destructure property 'Observable' of 'm'" (rxjs beside Angular, in a shell
// with bridged remotes). `qatjs compress`, which resolves each file as it is, built the same app.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import { importMap } from '../src/modules.js'

const root = join(process.cwd(), 'packages/toolchain/test/.out/deps-mixed')

describe('the dev import map: a package with CommonJS and ESM entries', () => {
  it('each entry is wrapped as what it is: the ESM one keeps its exports, the CommonJS one gets named ones', async () => {
    rmSync(root, { recursive: true, force: true })
    const dir = join(root, 'node_modules/mixed')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'deps-mixed', private: true, type: 'module', dependencies: { mixed: '1.0.0' } }))
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'mixed', version: '1.0.0', main: './index.js', exports: { '.': './index.js', './streams': './streams.js', './both': './both.js' } }))
    writeFileSync(join(dir, 'index.js'), "exports.legacy = 'cjs'\nexports.answer = 42\n")
    writeFileSync(join(dir, 'streams.js'), "export const Observable = 'esm-observable'\nexport const of = () => 'of'\n")
    writeFileSync(join(dir, 'both.js'), "export const named = 'n'\nexport default 'the-default'\n")
    const map = (await importMap(root)).imports
    const load = (spec: string) => import(pathToFileURL(join(root, 'node_modules/.qat/deps', String(map[spec]).replace('/@deps/', ''))).href + '?t=' + Math.random())
    const streams = await load('mixed/streams')
    expect([streams.Observable, streams.of()]).toEqual(['esm-observable', 'of'])
    const both = await load('mixed/both')
    expect([both.named, both.default]).toEqual(['n', 'the-default'])
    const main = await load('mixed')
    expect([main.legacy, main.answer, main.default.answer]).toEqual(['cjs', 42, 42])
  }, 60_000)
})
