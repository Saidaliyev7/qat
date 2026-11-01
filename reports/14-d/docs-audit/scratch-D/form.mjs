// docs/form.md:30-46 against packages/form/dist, in happy-dom
import { pkg } from './setup.mjs'
const { form } = await import(pkg('form/dist/index.js'))
const { root } = await import(pkg('qat/dist/index.js'))

root(() => {
  const f = form({
    email: { type: 'email', required: true, message: { valueMissing: 'Enter your email', typeMismatch: 'That is not an email' } },
    again: { type: 'password', validate: (v) => (v === 'x' ? false : true) },
  })
  const el = document.createElement('input')
  const again = document.createElement('input')
  document.body.append(el, again)
  f.field('email')(el)
  f.field('again')(again)
  console.log('attrs set:', el.getAttribute('type'), el.name, el.hasAttribute('required'))
  console.log('before any blur/submit: errors.email =', JSON.stringify(f.errors.email), '; aria-invalid =', el.getAttribute('aria-invalid'))
  again.value = 'x'
  again.dispatchEvent(new Event('input'))
  f.submit(() => {})()
  console.log('validate() returned false → message:', JSON.stringify(f.errors.again))
})
