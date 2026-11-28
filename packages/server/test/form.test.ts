// @vitest-environment node
// Progressive forms (additions §6.2.0): a form(schema) on a server-rendered route works without
// JavaScript — the native submit posts to the page (`?qat-form=<n>`), the server validates with the
// same schema and re-renders with the errors (422) or runs the form's own submit handler and
// redirects (303, POST/redirect/GET); with JavaScript the same markup resumes as the reactive form.
// (node: the server has no DOM; the browser side is form-resume.test.ts and examples/ssr)
import { afterEach, describe, expect, it } from 'vitest'
import { build } from './harness'
import { APPLY, server } from './form-app'
import { CASES } from './form-validity.cases.js'

afterEach(() => void delete (globalThis as any).__saved)

const post = (handler: (r: Request) => Promise<Response>, url: string, body: Record<string, string>, headers: Record<string, string> = {}) =>
  handler(new Request(url, { method: 'POST', body: new URLSearchParams(body), headers: { origin: new URL(url).origin, ...headers } }))
const errors = (html: string) => Object.fromEntries([...html.matchAll(/<p class="error" data-for="(\w+)"><!--,-->([^<]*)<\/p>/g)].map((m) => [m[1], m[2]]))
const VALID = { name: 'Ada', email: 'ada@example.org', age: '36', consent: 'on', again: 'ada@example.org' }

describe('progressive forms: the shared validation table (the server side; Chrome: examples/ssr/e2e/forms.spec.js)', async () => {
  const { constraints, validity, FLAGS } = await import('../src/form')
  const { parse } = await import('../src/dom')
  for (const c of CASES)
    it(`<${c.tag} ${c.attrs}> ${JSON.stringify(c.value)} → ${c.flag || 'valid'}`, () => {
      const el = parse(`<${c.tag} ${c.attrs}></${c.tag}>`).firstChild!
      const flags = validity(constraints(el), c.value)
      expect(FLAGS.find((f) => flags.has(f)) ?? '').toBe(c.flag)
    })
})

describe('progressive forms (no JavaScript)', () => {
  it('GET: the form posts to the page, each field carries its name, type and constraints', async () => {
    const f = build({ 'apply.qx': APPLY })
    const handler = await server(f.server)
    const html = await (await handler(new Request('http://localhost/apply?lang=en'))).text()
    expect(html).toContain('<form novalidate method="post" action="/apply?lang=en&amp;qat-form=0">')
    expect(html).toContain('<input required minlength="2" name="name">')
    expect(html).toContain('<input required name="email" type="email">')
    expect(html).toContain('<input min="18" name="age" type="number">')
    expect(html).toContain('<input required name="consent" type="checkbox">')
    expect(errors(html)).toEqual({})
  })

  it('an invalid post: the page again (422), with the schema’s messages and the values as posted', async () => {
    const f = build({ 'apply.qx': APPLY })
    const handler = await server(f.server)
    const res = await post(handler, 'http://localhost/apply?qat-form=0', { name: 'A', email: 'ada', age: '12', again: 'x' })
    expect(res.status).toBe(422)
    const html = await res.text()
    expect(errors(html)).toEqual({
      name: 'At least 2 letters',
      email: 'Please enter an email address.',
      age: 'Value must be greater than or equal to 18.',
      consent: 'Tick to agree',
      again: 'The emails differ',
    })
    expect(html).toContain('name="name" value="A" aria-invalid="true"')
    expect(html).toContain('name="age" type="number" value="12" aria-invalid="true"')
    // (the next post goes to the same endpoint)
    expect(html).toContain('action="/apply?qat-form=0"')
    expect((globalThis as any).__saved).toBeUndefined()
  })

  it('a valid post: the form’s own submit handler runs on the server; navigate() is the redirect (303)', async () => {
    const f = build({ 'apply.qx': APPLY })
    const handler = await server(f.server)
    const res = await post(handler, 'http://localhost/apply?qat-form=0', VALID)
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toBe('http://localhost/done?name=Ada')
    // the values as the reactive form gives them: a number, a boolean
    expect((globalThis as any).__saved).toEqual([{ name: 'Ada', email: 'ada@example.org', age: 36, consent: true, again: 'ada@example.org' }])
  })

  it('the handler’s f.setError re-renders with that error; without navigate() it is POST/redirect/GET to the page', async () => {
    const f = build({ 'apply.qx': APPLY })
    const handler = await server(f.server)
    const res = await post(handler, 'http://localhost/apply?qat-form=0', { ...VALID, email: 'taken@example.org', again: 'taken@example.org' })
    expect(res.status).toBe(422)
    expect(errors(await res.text())).toEqual({ email: 'Already registered' })

    const g = build({ 'plain.qx': `import { form } from '@qatjs/form'\nexport default function P() { let f = form({ q: { required: true } }); return <form on:submit={f.submit((v) => (globalThis.__saved = v))}><input ref={f.field('q')} /></form> }` })
    const h2 = await server(g.server)
    const back = await post(h2, 'http://localhost/search?page=2&qat-form=0', { q: 'kettle' })
    expect([back.status, back.headers.get('location')]).toEqual([303, 'http://localhost/search?page=2'])
    expect((globalThis as any).__saved).toEqual({ q: 'kettle' })
  })

  it('radios (D356): each keeps its value and gets the name, the field’s one is checked — the last was given the field’s value, the others no name', async () => {
    const g = build({ 'plan.qx': `import { form } from '@qatjs/form'\nexport default function P() { let f = form({ plan: { value: 'free', required: true }, who: { required: true } }); return <form on:submit={f.submit((v) => (globalThis.__saved = v))}><input type="radio" value="free" ref={f.field('plan')} /><input type="radio" value="pro" ref={f.field('plan')} /><input ref={f.field('who')} /></form> }` })
    const handler = await server(g.server)
    const html = await (await handler(new Request('http://localhost/plan'))).text()
    expect(html).toContain('<input type="radio" value="free" required name="plan" checked>')
    expect(html).toContain('<input type="radio" value="pro" required name="plan">')
    const res = await post(handler, 'http://localhost/plan?qat-form=0', { plan: 'pro' })
    expect(res.status).toBe(422)
    const again = await res.text()
    expect(again).toMatch(/<input type="radio" value="free" required name="plan"(?! checked)/)
    expect(again).toMatch(/<input type="radio" value="pro" required name="plan" checked/)
    const ok = await post(handler, 'http://localhost/plan?qat-form=0', { plan: 'pro', who: 'Ada' })
    expect([ok.status, (globalThis as any).__saved]).toEqual([303, { plan: 'pro', who: 'Ada' }])
  })

  it('a page answers GET, HEAD and its own form’s POST: PUT, DELETE and PATCH are 405 with what it allows (D358: each was the page, 200)', async () => {
    const f = build({ 'apply.qx': APPLY })
    const handler = await server(f.server)
    for (const method of ['PUT', 'DELETE', 'PATCH']) {
      const r = await handler(new Request('http://localhost/apply', { method, headers: { origin: 'http://localhost' } }))
      expect([method, r.status, r.headers.get('allow')]).toEqual([method, 405, 'GET, HEAD, POST'])
    }
    expect((await handler(new Request('http://localhost/apply', { method: 'HEAD' }))).status).toBe(200)
  })

  it('a cross-site post is refused (403); a post that is not a form is 415', async () => {
    const f = build({ 'apply.qx': APPLY })
    const handler = await server(f.server)
    expect((await post(handler, 'http://localhost/apply?qat-form=0', VALID, { origin: 'https://evil.example' })).status).toBe(403)
    const json = await handler(new Request('http://localhost/apply?qat-form=0', { method: 'POST', body: '{}', headers: { 'content-type': 'application/json', origin: 'http://localhost' } }))
    expect(json.status).toBe(415)
    expect((globalThis as any).__saved).toBeUndefined()
  })

  // (the post's origin, D324: Sec-Fetch-Site when the browser sends it; else Origin, else the Referer)
  describe('only the page’s own post is taken (14 D, owner’s CSRF cases)', () => {
    const url = 'http://localhost/apply?qat-form=0'
    const send = async (headers: Record<string, string>) => {
      const handler = await server(build({ 'apply.qx': APPLY }).server)
      return (await handler(new Request(url, { method: 'POST', body: new URLSearchParams(VALID), headers }))).status
    }
    const cases: [string, Record<string, string>, boolean][] = [
      // Sec-Fetch-Site absent (Safari before 16.4, a client that is not a browser)
      ['no Sec-Fetch-Site, the app’s Origin: taken', { origin: 'http://localhost' }, true],
      ['no Sec-Fetch-Site, a foreign Origin: refused', { origin: 'https://evil.example' }, false],
      ['no Sec-Fetch-Site, no Origin, no Referer: refused', {}, false],
      ['no Sec-Fetch-Site, Origin: null: refused', { origin: 'null' }, false],
      ['no Sec-Fetch-Site, no Origin, the app’s Referer: taken', { referer: 'http://localhost/apply?x=1' }, true],
      ['no Sec-Fetch-Site, no Origin, a foreign Referer: refused', { referer: 'https://evil.example/localhost' }, false],
      ['no Sec-Fetch-Site, a foreign Origin, the app’s Referer: refused (Origin decides)', { origin: 'https://evil.example', referer: 'http://localhost/' }, false],
      // Sec-Fetch-Site present: it decides
      ['same-origin: taken', { 'sec-fetch-site': 'same-origin', origin: 'http://localhost' }, true],
      ['same-origin under Referrer-Policy: no-referrer (Origin: null): taken', { 'sec-fetch-site': 'same-origin', origin: 'null' }, true],
      ['cross-site, Origin: null (a sandboxed frame): refused', { 'sec-fetch-site': 'cross-site', origin: 'null' }, false],
      ['cross-site, no Origin: refused', { 'sec-fetch-site': 'cross-site' }, false],
      ['same-site (a sibling subdomain): refused', { 'sec-fetch-site': 'same-site', origin: 'http://a.localhost' }, false],
      ['none (not from a page): refused', { 'sec-fetch-site': 'none' }, false],
    ]
    for (const [name, headers, taken] of cases)
      it(name, async () => {
        const status = await send(headers)
        expect(status === 403, `status ${status}`).toBe(!taken)
        if (!taken) expect((globalThis as any).__saved).toBeUndefined()
      })
  })
})

