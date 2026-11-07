// QX-VAULT-NO-CSP (Phase 13.2, D319): the page a vault opens in — index.html may not weaken the
// policy `qatjs compress` writes, nor carry what a strict one blocks
import { describe, expect, it } from 'vitest'
import { usesVault, vaultPage } from '../src/index'

const page = (head: string, body = '') => `<!doctype html><html><head>${head}</head><body>${body}<script type="module" src="/src/main.js"></script></body></html>`
const codes = (html: string) => vaultPage(html).map((d) => d.message)

describe('QX-VAULT-NO-CSP', () => {
  it('a plain page passes', () => {
    expect(vaultPage(page('<meta charset="utf-8"><title>Notes</title>'))).toEqual([])
    expect(vaultPage(page(`<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' 'sha256-abc'">`))).toEqual([])
    expect(vaultPage(page('<script src="https://cdn.example/x.js" integrity="sha384-abc" crossorigin></script>'))).toEqual([])
  })
  it("a policy with 'unsafe-inline', 'unsafe-eval', a wildcard or a scheme in script-src (or default-src)", () => {
    for (const weak of ["'unsafe-inline'", "'unsafe-eval'", '*', 'https:', 'data:'])
      expect(codes(page(`<meta http-equiv="Content-Security-Policy" content="script-src 'self' ${weak}">`)), weak).toEqual([expect.stringContaining(`allows ${weak} in script-src`)])
    expect(codes(page(`<meta http-equiv="content-security-policy" content="default-src 'self' 'unsafe-inline'">`))).toHaveLength(1)
  })
  it('an inline handler, a javascript: URL, a foreign script without integrity', () => {
    expect(codes(page('', '<button onclick="go()">go</button>'))).toEqual([expect.stringContaining('inline handler (onclick=)')])
    expect(codes(page('', '<a href="javascript:void 0">x</a>'))).toEqual([expect.stringContaining('javascript: URL')])
    expect(codes(page('<script src="https://cdn.example/x.js"></script>'))).toEqual([expect.stringContaining('https://cdn.example/x.js without integrity')])
    const [d] = vaultPage(page('<script src="//cdn.example/y.js"></script>'))
    expect([d.code, d.severity, d.file, d.line]).toEqual(['QX-VAULT-NO-CSP', 'error', 'index.html', 1])
  })
  it('usesVault: a store literal with persist: vault', () => {
    expect(usesVault({ 'a.js': "store({ state: {}, persist: 'vault' })" })).toBe(true)
    expect(usesVault({ 'a.js': "store({ state: {}, persist: 'local' })", 'b.js': '// vault' })).toBe(false)
  })
})
