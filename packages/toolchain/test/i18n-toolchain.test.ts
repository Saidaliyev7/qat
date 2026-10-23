// qat/i18n in the toolchain (Phase 9a B4) on examples/shop (en and az): QX-I18N-MISSING-KEY and
// QX-I18N-BARE-TEXT in qat check, i18n.d.ts, `qat i18n extract`, and compress's per-chunk message
// files, ICU compiled.
import { spawnSync } from 'node:child_process'
import { cpSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
describe('the toolchain: check, extract, types, the locale chunks (examples/shop in en and az)', () => {
  const repo = join(import.meta.dirname, '../../..')
  const bin = join(import.meta.dirname, '../bin/qat.js')
  const shop = join(repo, 'examples/shop')
  const copy = join(shop, 'test-results/i18n')
  const run = (args: string[]) => spawnSync(process.execPath, [bin, ...args], { cwd: copy, encoding: 'utf8' })
  const fresh = () => {
    rmSync(copy, { recursive: true, force: true })
    for (const f of ['index.html', 'package.json', 'openapi.json', 'policy.json', 'tsconfig.json', 'locales', 'src', 'public']) cpSync(join(shop, f), join(copy, f), { recursive: true })
  }
  const diags = () => JSON.parse(run(['check', '--no-types', '--json']).stdout).diagnostics as any[]

  it('the shop: no missing key, no bare text; i18n.d.ts types t() with each message’s params', () => {
    fresh()
    expect(diags().filter((d) => /^QX-I18N-/.test(d.code))).toEqual([])
    const dts = readFileSync(join(copy, 'i18n.d.ts'), 'utf8')
    expect(dts).toContain(`declare module 'qat/i18n' {`)
    expect(dts).toContain('"nav.cart": { count: string | number }')
    expect(dts).toContain('"products.reviews": { count: number }')
    expect(dts).toContain('"checkout.place": void')
  }, 120_000)
  it('a key one locale lacks: QX-I18N-MISSING-KEY naming it; every locale lacking it: both named, and extract fills them', () => {
    fresh()
    const az = JSON.parse(readFileSync(join(copy, 'locales/az.json'), 'utf8'))
    delete az.checkout.place
    writeFileSync(join(copy, 'locales/az.json'), JSON.stringify(az, null, 2))
    const f = join(copy, 'src/pages/done.qx')
    writeFileSync(f, readFileSync(f, 'utf8').replace("{t('done.heading')}", "{t('done.thanks')}"))
    const d = diags().filter((x) => x.code === 'QX-I18N-MISSING-KEY')
    expect(d.map((x) => [x.file, x.severity, x.message]).sort()).toEqual([
      ['src/pages/checkout.qx', 'error', "the message key 'checkout.place' is missing in locales/az.json"],
      ['src/pages/done.qx', 'error', "the message key 'done.thanks' is missing in every locale (locales/az.json, locales/en.json): add it, or run `qat i18n extract`"],
    ])
    const r = run(['i18n', 'extract', '--json'])
    expect(JSON.parse(r.stdout).added).toEqual({ az: ['checkout.place', 'done.thanks'], en: ['done.thanks'] })
    // (the files keep their nesting; the new values are TODO)
    expect(JSON.parse(readFileSync(join(copy, 'locales/en.json'), 'utf8')).done).toEqual({ heading: 'Thank you', order: 'Order {id} is on its way to {email}.', thanks: 'TODO' })
    expect(JSON.parse(readFileSync(join(copy, 'locales/az.json'), 'utf8')).checkout.place).toBe('TODO')
    expect(diags().filter((x) => x.code === 'QX-I18N-MISSING-KEY')).toEqual([])
  }, 120_000)
  it('bare text: QX-I18N-BARE-TEXT; i18n-ignore silences an element, and never reaches the page', () => {
    fresh()
    const f = join(copy, 'src/pages/reports.qx')
    writeFileSync(f, readFileSync(f, 'utf8').replace("<p>{t('reports.week', { count: 0 })}</p>", "<p>Orders this week</p><p i18n-ignore>Qat</p>"))
    const d = diags().filter((x) => x.code === 'QX-I18N-BARE-TEXT')
    expect(d).toEqual([expect.objectContaining({ file: 'src/pages/reports.qx', severity: 'warning', message: "bare text in JSX, 'Orders this week': write it with t('…') from qat/i18n, or mark the element i18n-ignore" })])
  }, 120_000)
  it('a default text: written by extract into the source locale (TODO elsewhere); QX-I18N-DEFAULT-DRIFT when the catalog differs; --defaults rewrites it; never in the output', async () => {
    fresh()
    const f = join(copy, 'src/pages/done.qx')
    writeFileSync(f, readFileSync(f, 'utf8').replace("{t('done.heading')}", "{t('done.heading', 'Thanks!')}<p>{t('done.next', 'Back soon')}</p>"))
    const drift = () => diags().filter((x) => x.code === 'QX-I18N-DEFAULT-DRIFT')
    expect(drift().map((x) => [x.file, x.severity, x.message])).toEqual([
      ['src/pages/done.qx', 'warning', `the default text of 'done.heading', "Thanks!", is not locales/en.json's: "Thank you" — change one, or run \`qat i18n extract --defaults\` to write the defaults into the catalog`],
    ])
    const r = JSON.parse(run(['i18n', 'extract', '--json']).stdout)
    expect([r.source, r.added, r.replaced]).toEqual(['en', { az: ['done.next'], en: ['done.next'] }, []])
    const en = () => JSON.parse(readFileSync(join(copy, 'locales/en.json'), 'utf8')).done
    expect(en()).toMatchObject({ heading: 'Thank you', next: 'Back soon' })
    expect(JSON.parse(readFileSync(join(copy, 'locales/az.json'), 'utf8')).done.next).toBe('TODO')
    expect(drift()).toHaveLength(1)
    expect(JSON.parse(run(['i18n', 'extract', '--json', '--defaults']).stdout).replaced).toEqual(['done.heading'])
    expect(en().heading).toBe('Thanks!')
    expect(drift()).toEqual([])
    // (the default is the catalog's business: the compiled call is t(key, params), in dev and in a build)
    const { compile } = await import('@qat/compiler')
    for (const dev of [false, true]) {
      const out = compile(readFileSync(f, 'utf8'), { filename: f, dev }).code
      expect(out).not.toContain('Thanks!')
      expect(out).toContain("t('done.heading')")
    }
  }, 120_000)
  it('compress: each chunk gets its own keys per locale, ICU compiled; the build has no message parser', async () => {
    fresh()
    const { compress } = await import('../src/compress.js')
    await compress({ root: copy, log: null })
    const dir = join(copy, 'dist/assets/i18n')
    const files = readdirSync(dir)
    const of = (chunk: string, l: string) => JSON.parse(readFileSync(join(dir, files.find((x) => x.startsWith(`${chunk}.${l}-`))!), 'utf8'))
    const checkout = of('checkout', 'az')
    expect(checkout).toMatchObject({ $schema: 'https://qat.dev/schema/messages/v1.json', locale: 'az' })
    expect(Object.keys(checkout.messages).sort()).toEqual(['checkout.email', 'checkout.heading', 'checkout.name', 'checkout.place', 'checkout.zip', 'title.checkout'])
    // (a plural: compiled to the runtime's parts)
    const list = files.find((x) => /review-count|list/.test(x) && x.includes('.en-'))!
    const reviews = JSON.parse(readFileSync(join(dir, list), 'utf8')).messages['products.reviews']
    expect(reviews).toEqual([['count', 'cardinal', { one: [['#'], ' review'], other: [['#'], ' reviews'] }]])
    // (each chunk's file holds its keys only: well under the whole catalog)
    const whole = readFileSync(join(copy, 'locales/az.json'), 'utf8').length
    for (const x of files.filter((n) => n.includes('.az-'))) expect(readFileSync(join(dir, x), 'utf8').length).toBeLessThan(whole)
  }, 180_000)
})
