// @vitest-environment happy-dom
import { root } from '@qatjs/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { form } from '../src'

afterEach(() => (document.body.innerHTML = ''))
const input = (attrs = '') => {
  document.body.insertAdjacentHTML('beforeend', `<input ${attrs}>`)
  return document.body.lastElementChild as HTMLInputElement
}
const type = (el: HTMLInputElement, v: string) => {
  el.value = v
  el.dispatchEvent(new Event('input'))
}

describe('form()', () => {
  it('dev: a pattern the browser cannot compile is said, with the field’s name', () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {})
    const f = form({ phone: { pattern: '[+0-9 ()-]{7,}' }, ok: { pattern: '[+0-9 \\(\\)\\-]{7,}' } })
    root(() => (f.field('phone')(input()), f.field('ok')(input())))
    expect(said).toHaveBeenCalledTimes(1)
    expect(String(said.mock.calls[0][0])).toContain('the pattern of "phone" is not valid')
    said.mockRestore()
  })
  it('a build says it too, and says an effect that loops in a sentence (D354: both were qatjs dev’s alone)', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {})
    const built = await import('../dist/min/index.js' as string)
    const f = built.form({ phone: { pattern: '[+0-9 ()-]{7,}' } })
    root(() => f.field('phone')(input()))
    expect(String(said.mock.calls[0]?.[0])).toContain('the pattern of "phone" is not valid')
    said.mockRestore()
    const { readFileSync, readdirSync } = await import('node:fs')
    const dir = process.cwd() + '/packages/qat/dist/min/'
    const core = readdirSync(dir).filter((f) => f.endsWith('.js')).map((f) => readFileSync(dir + f, 'utf8')).join('\n')
    expect(core).toContain('an effect keeps writing what it reads')
    expect(core).not.toContain('qat: effect loop')
  })
  it('a field that leaves the page no longer keeps the form invalid', async () => {
    const f = form({ name: {}, extra: { required: true } })
    const a = input()
    const b = input()
    let dispose!: () => void
    root(() => f.field('name')(a))
    root((d) => ((dispose = d), f.field('extra')(b)))
    expect(f.valid).toBe(false)
    dispose()
    expect(f.valid).toBe(true)
    const handler = vi.fn()
    await f.submit(handler)()
    expect(handler).toHaveBeenCalledTimes(1)
  })
  it('sets the schema as native attributes', () => {
    const f = form({ email: { type: 'email', required: true, maxLength: 40 }, code: { pattern: /[A-Z]{3}/ } })
    const a = input()
    const b = input()
    root(() => (f.field('email')(a), f.field('code')(b)))
    expect([a.type, a.name, a.required, a.maxLength]).toEqual(['email', 'email', true, 40])
    expect(b.getAttribute('pattern')).toBe('[A-Z]{3}')
  })
  it('values and the element stay in sync both ways', () => {
    const f = form({ name: { value: 'ann' }, age: { type: 'number' }, ok: { type: 'checkbox' } })
    const n = input()
    const a = input()
    const c = input('type="checkbox"')
    root(() => (f.field('name')(n), f.field('age')(a), f.field('ok')(c)))
    expect(n.value).toBe('ann')
    type(n, 'bob')
    type(a, '42')
    c.checked = true
    c.dispatchEvent(new Event('change'))
    expect({ ...f.values }).toEqual({ name: 'bob', age: 42, ok: true })
    f.values.name = 'cy'
    expect(n.value).toBe('cy')
  })
  it('a plain <input> whose schema says checkbox is one from the start: checked, its value kept (D367)', async () => {
    const f = form({ ok: { type: 'checkbox', required: true, value: true } })
    const c = input()
    root(() => f.field('ok')(c))
    expect([c.type, c.checked, f.values.ok, f.valid]).toEqual(['checkbox', true, true, true])
    const handler = vi.fn()
    await f.submit(handler)()
    expect(handler).toHaveBeenCalledTimes(1)
  })
  it('errors show once touched or after a submit attempt; messages from the schema', async () => {
    const f = form({ email: { type: 'email', required: true, message: { valueMissing: 'Email is required', typeMismatch: 'Not an email' } } })
    const el = input()
    root(() => f.field('email')(el))
    expect([f.valid, f.errors.email]).toEqual([false, '']) // invalid, but not shown yet
    const save = vi.fn()
    await f.submit(save)()
    expect(save).not.toHaveBeenCalled()
    expect(f.errors.email).toBe('Email is required')
    expect(document.activeElement).toBe(el)
    type(el, 'nope')
    expect(f.errors.email).toBe('Not an email')
    expect(el.getAttribute('aria-invalid')).toBe('true')
    type(el, 'a@b.co')
    expect([f.valid, f.errors.email, el.getAttribute('aria-invalid')]).toEqual([true, '', 'false'])
  })
  it('a message as a getter follows the locale: read at each check, so the next check speaks the new language (14 D, Q5)', async () => {
    const words: Record<string, string> = { en: 'Enter a title', de: 'Titel eingeben' }
    let locale = 'en'
    const f = form({ title: { required: true, message: { get valueMissing() { return words[locale] } } } })
    const el = input()
    root(() => f.field('title')(el))
    await f.submit(() => {})()
    expect(f.errors.title).toBe('Enter a title')
    locale = 'de'
    await f.submit(() => {})()
    expect(f.errors.title).toBe('Titel eingeben')
  })
  it('custom rules across fields, through setCustomValidity', () => {
    const f = form({ pw: { minLength: 4 }, again: { validate: (v: string, all) => v === all.pw || 'Passwords differ' } })
    const a = input()
    const b = input()
    root(() => (f.field('pw')(a), f.field('again')(b)))
    type(a, 'secret')
    type(b, 'secrex')
    b.dispatchEvent(new Event('blur'))
    expect(f.errors.again).toBe('Passwords differ')
    expect(b.validity.customError).toBe(true)
    type(a, 'secrex') // changing the other field re-checks this one
    expect(f.errors.again).toBe('')
  })
  it('submit: plain values, submitting state, server errors, reset', async () => {
    const f = form({ email: { type: 'email', required: true } })
    const el = input()
    root(() => f.field('email')(el))
    type(el, 'a@b.co')
    let during = false
    let got: unknown
    const e = new Event('submit', { cancelable: true })
    await f.submit(async (v) => {
      during = f.submitting
      got = v
    })(e)
    expect([e.defaultPrevented, during, f.submitting, got]).toEqual([true, true, false, { email: 'a@b.co' }])
    f.setError('email', 'Taken')
    expect([f.errors.email, f.valid, el.getAttribute('aria-invalid')]).toEqual(['Taken', false, 'true'])
    type(el, 'c@d.co') // editing clears a server error
    expect([f.errors.email, el.getAttribute('aria-invalid')]).toEqual(['', 'false'])
    f.reset()
    expect([el.value, f.touched.email]).toEqual(['', false])
  })
  it('a submit while one is pending is ignored, its default prevented; once it ends, the next runs (D262)', async () => {
    const f = form({ email: { type: 'email', required: true } })
    const el = input()
    root(() => f.field('email')(el))
    type(el, 'a@b.co')
    let runs = 0
    let done = () => {}
    const send = f.submit(() => (runs++, new Promise<void>((r) => (done = r))))
    const first = send(new Event('submit', { cancelable: true }))
    const again = new Event('submit', { cancelable: true })
    await send(again)
    expect([runs, f.submitting, again.defaultPrevented]).toEqual([1, true, true])
    done()
    await first
    expect(f.submitting).toBe(false)
    const third = send(new Event('submit', { cancelable: true }))
    expect(runs).toBe(2)
    done()
    await third
  })
  describe('what nobody writes on purpose (D356)', () => {
    const html = (h: string) => {
      document.body.insertAdjacentHTML('beforeend', h)
      return document.body.lastElementChild as any
    }
    it('dev: a field the schema has not, and a validate that is async, are said', () => {
      const f = form({ email: {}, name: { validate: (async () => 'never shown') as any } })
      expect(() => (f as any).field('emial')(input())).toThrow('field("emial") is not in this form\'s schema (it has: email, name)')
      const said = vi.spyOn(console, 'error').mockImplementation(() => {})
      root(() => f.field('name')(input()))
      expect(String(said.mock.calls[0]?.[0])).toContain('the validate of "name" is async')
      said.mockRestore()
    })
    it('radios: one name, several inputs — each keeps its own value, the checked one is the field’s', () => {
      const f = form({ plan: { value: 'free' } })
      const [free, pro] = [...html('<p><input type="radio" value="free"><input type="radio" value="pro"></p>').children] as HTMLInputElement[]
      root(() => (f.field('plan')(free), f.field('plan')(pro)))
      // (every radio was given the field's value: the group could only say '')
      expect([free.value, pro.value, free.checked, pro.checked, free.name, pro.name]).toEqual(['free', 'pro', true, false, 'plan', 'plan'])
      pro.checked = true
      pro.dispatchEvent(new Event('change'))
      expect(f.values.plan).toBe('pro')
      f.values.plan = 'free'
      expect([free.checked, pro.checked, free.value, pro.value]).toEqual([true, false, 'free', 'pro'])
      f.reset()
      expect([free.checked, pro.checked]).toEqual([true, false])
    })
    it('a name on two inputs (a layout for the phone, one for the desk): the one that leaves does not take the other’s rules with it', async () => {
      const f = form({ name: { required: true } })
      const a = input()
      const b = input()
      const leave = root((d) => (f.field('name')(a), d))
      root(() => f.field('name')(b))
      leave()
      const handler = vi.fn()
      await f.submit(handler)()
      expect([f.valid, handler.mock.calls.length]).toEqual([false, 0])
    })
    it('message: "" is no message, not no rule — the field was valid whatever it held', async () => {
      const f = form({ name: { required: true, message: '' } })
      root(() => f.field('name')(input()))
      const handler = vi.fn()
      await f.submit(handler)()
      expect([f.valid, handler.mock.calls.length, f.errors.name === '']).toEqual([false, 0, false])
    })
    it('a select whose options come after it (a load’s): it shows the field’s value once they are there', async () => {
      const f = form({ country: { value: 'az' } })
      const el = html('<select></select>') as HTMLSelectElement
      const leave = root((d) => (f.field('country')(el), d))
      el.insertAdjacentHTML('beforeend', '<option value="tr">TR</option><option value="az">AZ</option>')
      await new Promise((r) => setTimeout(r, 0))
      expect([el.value, f.values.country]).toEqual(['az', 'az'])
      leave()
    })
    it('<select multiple>: the field is the list of what is selected (it was the first one alone)', () => {
      const f = form({ tags: { value: ['b'] } })
      const el = html('<select multiple><option value="a">A</option><option value="b">B</option><option value="c">C</option></select>') as HTMLSelectElement
      root(() => f.field('tags')(el))
      const selected = () => [...el.options].filter((o) => o.selected).map((o) => o.value)
      expect(selected()).toEqual(['b'])
      el.options[2].selected = true
      el.dispatchEvent(new Event('change'))
      expect([...f.values.tags]).toEqual(['b', 'c'])
      f.values.tags = ['a']
      expect(selected()).toEqual(['a'])
    })
  })
})
