// @vitest-environment happy-dom
// Security review 14-d: what @qat/devtools report() lets out. The registry is filled by hand, as
// compiled output fills it (the same way packages/devtools/test/devtools.test.ts does).
// Run: npx vitest run reports/14-d/security/report-redaction.test.ts
import { component, on, render, signal } from 'qat'
import { secret } from 'qat/secret'
import { describe, expect, it } from 'vitest'
import { report } from '../../../packages/devtools/src/index'
import { hot } from '../../../packages/devtools/src/hot'

const type = (el: HTMLInputElement, v: string) => {
  el.value = v
  el.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('report() redaction', () => {
  it('a password typed into a password field: the log is redacted, the snapshot is not', () => {
    // exactly the devtools suite's own case ("never enters the log"), then report()
    const pw = hot.signal('src/pw.js', 'pw', signal, '')
    const input = document.createElement('input')
    input.type = 'password'
    on(input, 'input', hot.h('src/pw.qx', 'Pw.bind:value<input>', (e: any) => pw.set(e.target.value)))
    document.body.append(input)
    type(input, 'hunter2')
    const text = JSON.stringify(report())
    console.log('module signal behind a password field, in report():', text.includes('hunter2'), text.match(/"src\/pw\.js#pw":"[^"]*"/)?.[0])
    expect(text).toContain('hunter2')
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
    console.log('component state behind a password input, in report():', text.includes('correct horse'), 'redacted list:', JSON.stringify(r.redacted))
    expect(text).toContain('correct horse battery staple')
    dispose()
    b.remove()
  })

  it('…and @qat/report-sentry ships that report() to Sentry with the next error', async () => {
    const { capture } = await import('../../../packages/report-sentry/src/index')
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
    console.log('Sentry envelope carries the password:', sent[0].includes('Tr0ub4dor&3'), '| envelope bytes:', sent[0].length)
    expect(sent[0]).toContain('Tr0ub4dor&3')
    input.remove()
  })

  it('a card number typed into a text field (autocomplete=cc-number) is in the action log', () => {
    const cc = hot.signal('src/pay.js', 'cc', signal, '')
    const input = document.createElement('input')
    input.setAttribute('autocomplete', 'cc-number')
    on(input, 'input', hot.h('src/pay.qx', 'Pay.bind:value<input>', (e: any) => cc.set(e.target.value)))
    document.body.append(input)
    type(input, '4111111111111111')
    const text = JSON.stringify(report())
    console.log('cc-number in report():', (text.match(/4111111111111111/g) ?? []).length, 'times')
    expect(text).toContain('4111111111111111')
    input.remove()
  })

  it('URL query/fragment tokens and console.error text are kept verbatim', () => {
    history.replaceState(null, '', '/reset?token=RESET-TOKEN-123&email=ada%40example.com')
    console.error('GET https://api.example/me?api_key=SK_LIVE_abc failed: 401 for ada@example.com')
    const r: any = report()
    console.log('url:', r.url, '| errors[-1]:', r.errors.at(-1)?.message)
    expect(r.url).toContain('RESET-TOKEN-123')
    expect(JSON.stringify(r.errors)).toContain('SK_LIVE_abc')
  })

  it('a Secret<T> in a signal: opaque in the snapshot (what leaks is not the value)', () => {
    const t = hot.signal('src/sess.js', 'tok', signal, secret('tok-SECRET-VALUE'))
    const b = document.createElement('button')
    on(b, 'click', hot.h('src/sess.qx', 'S.on:click<button>', () => t.set(secret('tok-SECRET-NEXT'))))
    document.body.append(b)
    b.click()
    const text = JSON.stringify(report())
    console.log('Secret value in report():', text.includes('SECRET-VALUE') || text.includes('SECRET-NEXT'))
    expect(text).not.toContain('SECRET-NEXT')
    b.remove()
  })
})
