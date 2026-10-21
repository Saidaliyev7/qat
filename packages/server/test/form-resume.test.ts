// @vitest-environment happy-dom
// Progressive forms, with JavaScript: the server's form markup resumes as the reactive form(), no
// node rebuilt (the no-JavaScript side: form.test.ts; in Chrome: examples/ssr/e2e/forms.spec.js).
import { afterEach, describe, expect, it } from 'vitest'
import { build, nodes, resume, tick } from './harness'
import { APPLY, server } from './form-app'

afterEach(() => {
  document.head.innerHTML = ''
  document.body.innerHTML = ''
})

describe('progressive forms (JavaScript resumes)', () => {
  it('the same markup becomes the reactive form: every node kept, errors live, the handler runs in the browser', async () => {
    const f = build({ 'apply.qx': APPLY })
    const handler = await server(f.server)
    const html = await (await handler(new Request('http://localhost/apply'))).text()
    let before: Node[] = []
    const { root } = await resume(html, f.client, () => (before = nodes(document.getElementById('app')!)))
    await tick(10)
    expect(nodes(root).filter((n) => !before.includes(n))).toEqual([])
    const form = root.querySelector('form')!
    expect(form.getAttribute('action')).toBe('/apply?qat-form=0')
    const name = root.querySelector('input[name=name]') as HTMLInputElement
    name.value = 'A'
    name.dispatchEvent(new Event('input'))
    name.dispatchEvent(new Event('blur'))
    await tick()
    expect(root.querySelector('[data-for=name]')!.textContent).toBe('At least 2 letters')
  })
})
