// @vitest-environment happy-dom
// <Form>, <Field> (9c B1), both surfaces, over a real form() (@qatjs/form, run against the same runtime
// sources the components are compiled to): the label, the required marker and the type from the
// schema; the error after a submit, as the input's description; the values to the handler; a
// control given as the child; a field bound by `of` outside a <Form>.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { transformSync } from 'esbuild'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { ENTRIES } from '../../compiler/test/harness'
import { component } from '../../qat/src/index'
import { load, mount } from './harness'
const STARTED = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

let form: (schema: any, o?: any) => any
beforeAll(async () => {
  // (@qatjs/form's source on the runtime sources: one reactive graph with the compiled components)
  const out = join(process.cwd(), 'packages/ui/test/.out/form-src')
  mkdirSync(out, { recursive: true })
  const code = transformSync(readFileSync(join(process.cwd(), 'packages/form/src/index.ts'), 'utf8'), { loader: 'ts', format: 'esm' }).code.replace(/from (['"])(@qatjs\/core[^'"]*)\1/g, (m, _q, spec) => (ENTRIES[spec] ? `from ${ENTRIES[spec]}` : m))
  const file = join(out, `index-${process.pid}-${STARTED}.mjs`)
  writeFileSync(file, code)
  form = (await import(file)).form
})
afterEach(() => (document.body.innerHTML = ''))
const type = (el: HTMLInputElement | HTMLTextAreaElement, v: string) => ((el.value = v), el.dispatchEvent(new Event('input', { bubbles: true })))
const tick = () => new Promise((r) => setTimeout(r, 0))

for (const surface of ['qx', 'tsx']) {
  describe(`<Form>, <Field> (.${surface})`, () => {
    it('a field from the schema: its label for the input, the required marker, the type; the error after a submit, as its description', async () => {
      const { Form, Field } = await load(`form/form.${surface}`)
      const f = form({ email: { type: 'email', required: true, message: { valueMissing: 'Enter your email' } } })
      const got: any[] = []
      const t = await mount(Form, { of: f, submit: (v: any) => got.push(v), children: () => component(Field, { name: 'email', label: 'Email' }) })
      const input = t.q('input') as HTMLInputElement
      const label = t.q('label')
      expect([label.getAttribute('for'), label.textContent, input.type, input.required]).toEqual([input.id, 'Email*', 'email', true])
      t.q('form').dispatchEvent(new Event('submit', { cancelable: true }))
      await tick()
      expect(t.q('.ui-field-error').textContent).toBe('Enter your email')
      expect(document.getElementById(input.getAttribute('aria-describedby')!)!.textContent).toBe('Enter your email')
      expect(got).toEqual([])
      type(input, 'ada@example.com')
      t.q('form').dispatchEvent(new Event('submit', { cancelable: true }))
      await tick()
      expect(got).toEqual([{ email: 'ada@example.com' }])
      expect(t.all('.ui-field-error')).toHaveLength(0)
    })
    it('a control given as the child (a <textarea>): bound, labelled, its error shown', async () => {
      const { Form, Field } = await load(`form/form.${surface}`)
      const f = form({ note: { required: true, minLength: 3, message: 'Write a note' } })
      const t = await mount(Form, {
        of: f,
        children: () => component(Field, { name: 'note', label: 'Note', children: () => document.createElement('textarea') }),
      })
      const area = t.q('textarea') as HTMLTextAreaElement
      expect([t.q('label').getAttribute('for'), area.required, area.name]).toEqual([area.id, true, 'note'])
      t.q('form').dispatchEvent(new Event('submit', { cancelable: true }))
      await tick()
      expect(t.q('.ui-field-error').textContent).toBe('Write a note')
    })
    it('bound by `of`, outside a <Form>; a field that is not required has no marker', async () => {
      const { Field } = await load(`form/form.${surface}`)
      const f = form({ city: { minLength: 2 } })
      const t = await mount(Field, { of: f, name: 'city', label: 'City', help: 'Optional' })
      expect([t.q('label').textContent, t.q('.ui-field-help').textContent, (t.q('input') as HTMLInputElement).name]).toEqual(['City', 'Optional', 'city'])
      type(t.q('input') as HTMLInputElement, 'Baku')
      expect(f.values.city).toBe('Baku')
    })
  })
}
