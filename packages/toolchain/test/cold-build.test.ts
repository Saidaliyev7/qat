// 10b B3, D288 (option B): `store({ … cold: true })` in an app — the shop's cart marked cold. The
// build routes its module to @qatjs/core/cold (the bundle has coldStore); `qatjs dev` serves the module so too.
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { compress } from '../src/compress.js'
import { createTransformer } from '../src/transform.js'

const repo = join(import.meta.dirname, '../../..')
const shop = join(import.meta.dirname, '.out/cold-build/shop')

describe('a cold store in an app', () => {
  rmSync(shop, { recursive: true, force: true })
  cpSync(join(repo, 'examples/shop'), shop, { recursive: true, filter: (s) => !/[\\/](dist|dist-[^\\/]*|build|node_modules|test-results|playwright-report|\.out|\.qat[^\\/]*|e2e)$/.test(s) })
  // (links made absolute: as written, `../../../../packages/x` points nowhere from the copy, and
  // compress now stops on an import nothing resolves — the build had left them bare, 14 D)
  cpSync(join(repo, 'examples/shop/node_modules'), join(shop, 'node_modules'), { recursive: true, verbatimSymlinks: false, filter: (s) => !/[\\/]\.qat$/.test(s) })
  const cart = join(shop, 'src/stores/cart.js')
  writeFileSync(cart, readFileSync(cart, 'utf8').replace("  name: 'cart',", "  name: 'cart',\n  cold: true,"))

  it('qatjs compress: the cart is a coldStore', async () => {
    await compress({ root: shop, cache: false, log: null })
    const js = (dir: string) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && /\.m?js$/.test(f.name)).map((f) => readFileSync(join(f.parentPath, f.name), 'utf8')).join('\n')
    expect(js(join(shop, 'dist/assets'))).toContain('qat-cold-')
    // (the shop renders no route on a server — its routes read the session's browser storage — so it has no dist/server)
    if (existsSync(join(shop, 'dist/server'))) expect(js(join(shop, 'dist/server'))).toContain('qat-cold-')
  }, 120_000)
  it('qatjs dev: the module imports @qatjs/core/cold', async () => {
    const t = createTransformer({ root: shop, hmr: true, env: { names: { public: [], private: [] }, client: {}, runtime: [] } })
    const r = await t.transform(cart)
    expect(r.code).toMatch(/import \{ coldStore as store \} from '[^']*qat[^']*cold/)
  })
})
