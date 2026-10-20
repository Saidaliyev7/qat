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

## Offline forms

`@qat/form/offline` is a `form(schema, options)` that sends itself. With `offline: true`, a
submission made without network waits in IndexedDB and is sent, in order, when the network
returns:

```jsx
// contact.qx
import { form } from '@qat/form/offline'

export default function Contact() {
  let f = form(
    { email: { type: 'email', required: true }, message: { required: true } },
    {
      action: '/api/messages',
      offline: true,
      onSubmitted: (reply, values) => console.log('sent', values.message, reply),
      onFailed: (error, values) => console.log(error.status, error.message),
    },
  )
  return (
    <form novalidate on:submit={f.submit()}>
      <input ref={f.field('email')} />
      <textarea ref={f.field('message')} />
      <button disabled={f.submitting}>Send</button>
      {if (f.queued)}<p role="status">{f.queued} queued: sent when you are back online</p>{/if}
      {if (f.error)}<p role="alert">{f.error}</p>{/if}
    </form>
  )
}
```

- **`f.submit()`** validates like the plain form, then sends the values as JSON to `action`
  (`method` defaults to `'POST'`; `headers` are added). `f.submit(handler)` is still the plain
  form's submit.
- **Results** go to `onSubmitted(result, values)` for a 2xx response (`result` is the JSON body,
  or its text), and to `onFailed({ status, message }, values)` for any other. `message` is the
  body's `message`, else its text. A **409** also sets `f.error` to that message: the server
  says the submission conflicts, so the form shows it. The next submit clears `f.error`.
- **Without network:** when `navigator.onLine` is false, or `fetch` fails, the submission goes
  to the queue and `f.queued` counts this form's waiting submissions. The count stays right
  across a reload, and across tabs.
- **Replay**, oldest first, under a Web Lock, so only one replayer runs at a time. A page replays
  on the `online` event, and at start when something is waiting. With a
  [`qat compress --pwa`](compress.md#offline-and-installable---pwa) build, the service worker
  also replays on Background Sync, even with no page open. A replay stops at the first network
  failure, which keeps the order. Its results go to the callbacks of every open form with that
  `name`.
- `name` (default: `` `${method} ${action}` ``) routes the results. `queue` replaces the
  IndexedDB store (`idbQueue`) with any `{ add, all, delete }`, for tests.
- Without `offline: true`, a network failure is `onFailed({ status: 0, … })`.

The entry is separate: an app that does not import it pays nothing. The form core is 1.14 kB;
`@qat/form/offline` adds about 0.95 kB.
