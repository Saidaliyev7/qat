// @vitest-environment happy-dom
// What report() lets out (Phase 14 D, H1): the outside review's reproductions
// (reports/14-d/security/report-redaction.test.ts), each now kept out. The registry is filled by
// hand, as compiled output fills it (the same way devtools.test.ts does).
import { component, on, render, signal } from '@qatjs/core'
import { secret } from '@qatjs/core/secret'
import { describe, expect, it } from 'vitest'
import { report } from '../src/index'
import { hot } from '../src/hot'

const type = (el: HTMLInputElement, v: string) => {
  el.value = v
  el.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('report() redaction: what it lets out (14 D, H1)', () => {
  it('a password typed into a password field: kept out of the snapshot too, its id listed', () => {
    // exactly the devtools suite's own case ("never enters the log"), then report()
    const pw = hot.signal('src/pw.js', 'pw', signal, '')
    const input = document.createElement('input')
    input.type = 'password'
    on(input, 'input', hot.h('src/pw.qx', 'Pw.bind:value<input>', (e: any) => pw.set(e.target.value)))
    document.body.append(input)
    type(input, 'hunter2')
    const text = JSON.stringify(report())
    expect(text).not.toContain('hunter2')
    expect((report() as any).redacted).toContain('src/pw.js#pw')
    input.remove()
  })

  it('component state bound to a password input (bind:value on a plain state, not form())', async () => {
    let input!: HTMLInputElement
    const Login = hot.c('src/login.qx', 'Login', () => {
      const pw = hot.s('pw', 'string', () => signal(''))
      input = document.createElement('input')
      input.type = 'password'
      input.name = 'password'
      on(input, 'input', hot.h('src/login.qx', 'Login.bind:value<input>', (e: any) => pw.set(e.target.value)))
      return input
    })
    const dispose = render(() => component(Login, {}), document.body)
    type(input, 'correct horse battery staple')
    // a later click starts a new base snapshot (the sequence's start state) with the value in it
    const b = document.createElement('button')
    on(b, 'click', hot.h('src/login.qx', 'Login.on:click<button>', () => {}))
    document.body.append(b)
    b.click()
    const r: any = report()
    const text = JSON.stringify(r)
    expect(text).not.toContain('correct horse battery staple')
    dispose()
    b.remove()
  })

  it('@qatjs/report-sentry attaches report() only when asked: not by default', async () => {
    const { capture } = await import('../../report-sentry/src/index')
    const pw = hot.signal('src/signin.js', 'password', signal, '')
    const input = document.createElement('input')
    input.type = 'password'
    on(input, 'input', hot.h('src/signin.qx', 'SignIn.bind:value<input>', (e: any) => pw.set(e.target.value)))
    document.body.append(input)
    type(input, 'Tr0ub4dor&3')
    const sent: string[] = []
    const real = globalThis.fetch
    globalThis.fetch = (async (_u: unknown, init: any) => (sent.push(String(init.body)), new Response('{}'))) as any
    try {
      await capture(new Error('checkout failed'), { dsn: 'https://publickey@sentry.example/42' })
    } finally {
      globalThis.fetch = real
    }
    expect(sent[0]).not.toContain('qat-report.json')
    expect(sent[0]).not.toContain('Tr0ub4dor&3')
    input.remove()
  })

  it('a card number typed into a text field (autocomplete=cc-number): kept out', () => {
    const cc = hot.signal('src/pay.js', 'cc', signal, '')
    const input = document.createElement('input')
    input.setAttribute('autocomplete', 'cc-number')
    on(input, 'input', hot.h('src/pay.qx', 'Pay.bind:value<input>', (e: any) => cc.set(e.target.value)))
    document.body.append(input)
    type(input, '4111111111111111')
    const text = JSON.stringify(report())
    expect(text).not.toContain('4111111111111111')
    input.remove()
  })

  it('a token in the URL or in an error message: scrubbed; the rest of them kept', () => {
    history.replaceState(null, '', '/reset?token=RESET-TOKEN-123&email=ada%40example.com')
    console.error('GET https://api.example/me?api_key=SK_LIVE_abc failed: 401 for ada@example.com')
    const r: any = report()
    expect(r.url).toBe('/reset?token=[redacted]&email=ada%40example.com')
    expect(JSON.stringify(r.errors)).not.toContain('SK_LIVE_abc')
    expect(r.errors.at(-1)?.message).toContain('api_key=[redacted] failed: 401')
  })

  it('a Secret<T> in a signal: opaque in the snapshot (what leaks is not the value)', () => {
    const t = hot.signal('src/sess.js', 'tok', signal, secret('tok-SECRET-VALUE'))
    const b = document.createElement('button')
    on(b, 'click', hot.h('src/sess.qx', 'S.on:click<button>', () => t.set(secret('tok-SECRET-NEXT'))))
    document.body.append(b)
    b.click()
    const text = JSON.stringify(report())
    expect(text).not.toContain('SECRET-NEXT')
    b.remove()
  })
})
