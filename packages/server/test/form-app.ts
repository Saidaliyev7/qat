// The form page the progressive-form tests render (form.test.ts, form-resume.test.ts).
import { vi } from 'vitest'
import { TEMPLATE } from './harness'

export const APPLY = `import { form } from '@qatjs/form'
import { navigate } from '@qatjs/router'
export default function Apply() {
  let f = form({
    name: { required: true, minLength: 2, message: { valueMissing: 'Enter your name', tooShort: 'At least 2 letters' } },
    email: { type: 'email', required: true },
    age: { type: 'number', min: 18 },
    consent: { type: 'checkbox', required: true, message: 'Tick to agree' },
    again: { validate: (v, all) => v === all.email || 'The emails differ' },
  })
  const save = async (values) => {
    await new Promise((r) => setTimeout(r, 5))
    if (values.email === 'taken@example.org') return f.setError('email', 'Already registered')
    ;(globalThis.__saved ??= []).push(values)
    navigate('/done?name=' + encodeURIComponent(values.name))
  }
  return <main>
    <h1>Apply</h1>
    <form novalidate on:submit={f.submit(save)}>
      <label>Name <input ref={f.field('name')} /></label>
      {if (f.errors.name)}<p class="error" data-for="name">{f.errors.name}</p>{/if}
      <label>Email <input ref={f.field('email')} /></label>
      {if (f.errors.email)}<p class="error" data-for="email">{f.errors.email}</p>{/if}
      <label>Age <input ref={f.field('age')} /></label>
      {if (f.errors.age)}<p class="error" data-for="age">{f.errors.age}</p>{/if}
      <label><input ref={f.field('consent')} /> I agree</label>
      {if (f.errors.consent)}<p class="error" data-for="consent">{f.errors.consent}</p>{/if}
      <label>Email again <input ref={f.field('again')} /></label>
      {if (f.errors.again)}<p class="error" data-for="again">{f.errors.again}</p>{/if}
      <button disabled={f.submitting}>Apply</button>
    </form>
  </main>
}`

export async function server(entry: string) {
  vi.resetModules()
  const s = await import('@qatjs/server')
  await import('@qatjs/server/form')
  const app = (await import(/* @vite-ignore */ entry)).default
  return s.createHandler({ app, template: TEMPLATE, mode: 'server' } as any)
}
