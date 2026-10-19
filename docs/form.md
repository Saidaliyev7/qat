# Forms

`form(schema)` puts forms on the browser's own constraint validation — the same rules the browser
enforces and `:invalid` styles, with reactive values, errors and submit state:

```jsx
// signup.qx
import { form } from '@qat/form'

export default function Signup() {
  let f = form({
    email: { type: 'email', required: true, message: { valueMissing: 'Enter your email', typeMismatch: 'That is not an email' } },
    password: { type: 'password', minLength: 8 },
    again: { type: 'password', validate: (v, all) => v === all.password || 'The passwords differ' },
  })
  const save = async (values) => console.log('saving', values)
  return (
    <form novalidate on:submit={f.submit(save)}>
      <input ref={f.field('email')} />
      {if (f.errors.email)}<p class="error">{f.errors.email}</p>{/if}
      <input ref={f.field('password')} />
      <input ref={f.field('again')} />
      {if (f.errors.again)}<p class="error">{f.errors.again}</p>{/if}
      <button disabled={f.submitting}>Sign up</button>
    </form>
  )
}
```

- **`f.field(name)` is a `ref`**: it sets the schema's attributes on the element (`type`, `name`,
  `required`, `min`/`max`/`step`, `minlength`/`maxlength`, `pattern`), and keeps the element and
  `f.values[name]` in sync both ways (numbers for `type: 'number'`, booleans for checkboxes).
- **Errors** are the element's native validity, as a message: the schema's `message` (one string,
  or one per validity flag: `valueMissing`, `typeMismatch`, `patternMismatch`, `tooShort`,
  `tooLong`, `rangeUnderflow`, `rangeOverflow`, `stepMismatch`, `badInput`), else the browser's own
  localized message. A field's error shows once it was blurred or a submit was attempted; the
  element gets `aria-invalid`.
- **`validate(value, values)`** adds a rule (it may compare fields) through `setCustomValidity`:
  return a message or `false` when invalid.
- **`f.submit(handler)`** is an `on:submit` handler: it prevents the default, shows every error,
  focuses the first invalid field, or runs `handler(values)` (plain values) with `f.submitting`
  true meanwhile. Add `novalidate` to the `<form>` so the browser's bubbles don't block it.
- `f.valid`, `f.touched[name]`, `f.setError(name, message)` (server errors, cleared when the field
  is edited), `f.reset()`.
