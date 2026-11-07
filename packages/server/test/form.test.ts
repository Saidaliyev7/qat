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

  it('a cross-site post is refused (403); a post that is not a form is 415', async () => {
    const f = build({ 'apply.qx': APPLY })
    const handler = await server(f.server)
    expect((await post(handler, 'http://localhost/apply?qat-form=0', VALID, { origin: 'https://evil.example' })).status).toBe(403)
    const json = await handler(new Request('http://localhost/apply?qat-form=0', { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } }))
    expect(json.status).toBe(415)
    expect((globalThis as any).__saved).toBeUndefined()
  })

  it('an opaque origin (`null`, or none) from another site is refused; the page’s own under no-referrer is not (14 D, docs audit)', async () => {
    const f = build({ 'apply.qx': APPLY })
    const handler = await server(f.server)
    const url = 'http://localhost/apply?qat-form=0'
    // (a sandboxed frame on another site posts with `Origin: null`; an old client may send none)
    expect((await post(handler, url, VALID, { origin: 'null', 'sec-fetch-site': 'cross-site' })).status).toBe(403)
    expect((await post(handler, url, VALID, { origin: 'null', 'sec-fetch-site': 'same-site' })).status).toBe(403)
    const none = await handler(new Request(url, { method: 'POST', body: new URLSearchParams(VALID), headers: { 'sec-fetch-site': 'cross-site' } }))
    expect(none.status).toBe(403)
    expect((globalThis as any).__saved).toBeUndefined()
    // (the page's own form under `Referrer-Policy: no-referrer` says null and same-origin; a client
    // that sends neither header is let through, as before)
    expect((await post(handler, url, VALID, { origin: 'null', 'sec-fetch-site': 'same-origin' })).status).not.toBe(403)
    expect((await handler(new Request(url, { method: 'POST', body: new URLSearchParams(VALID) }))).status).not.toBe(403)
  })
})

