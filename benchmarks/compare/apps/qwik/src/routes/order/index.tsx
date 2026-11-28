import { $, component$, useSignal, useStore } from '@builder.io/qwik'
import { api } from '../../api'

const FIELDS = [
  ['name', 'Name', 'text'],
  ['email', 'Email', 'email'],
  ['qty', 'Quantity', 'number'],
] as const
type Field = (typeof FIELDS)[number][0]

export default component$(() => {
  const values = useStore({ name: '', email: '', qty: '1' })
  const errors = useSignal<Partial<Record<Field, string>>>({})
  const busy = useSignal(false)
  const done = useSignal(0)
  const submit = $(async () => {
    const found: Partial<Record<Field, string>> = {}
    if (values.name.trim().length < 2) found.name = 'Enter your name'
    if (!/^\S+@\S+\.\S+$/.test(values.email)) found.email = 'Enter an email address'
    if (!(Number(values.qty) >= 1 && Number(values.qty) <= 10)) found.qty = 'From 1 to 10'
    errors.value = found
    if (Object.keys(found).length) return
    busy.value = true
    try {
      done.value = (await api.order({ ...values, qty: Number(values.qty) })).id
    } catch (x: any) {
      if (x.status !== 422) throw x
      errors.value = x.body.errors
    } finally {
      busy.value = false
    }
  })
  return (
    <>
      <h1>Order</h1>
      <form noValidate preventdefault:submit onSubmit$={submit}>
        {FIELDS.map(([name, label, type]) => (
          <label key={name}>
            {label}
            <input id={name} type={type} value={values[name]} onInput$={(_, el) => (values[name] = el.value)} />
            {errors.value[name] && (
              <span class="error" data-for={name}>
                {errors.value[name]}
              </span>
            )}
          </label>
        ))}
        <button id="submit" disabled={busy.value}>
          Place the order
        </button>
      </form>
      {done.value > 0 && <p id="done">Order #{done.value} placed</p>}
    </>
  )
})
