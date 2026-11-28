import { useSignal } from '@preact/signals'
import { api } from '../api.js'

const RULES = {
  name: (v) => (v.trim().length >= 2 ? '' : 'Enter your name'),
  email: (v) => (/^\S+@\S+\.\S+$/.test(v) ? '' : 'Enter an email address'),
  qty: (v) => (Number(v) >= 1 && Number(v) <= 10 ? '' : 'From 1 to 10'),
}

export default function Order() {
  const values = useSignal({ name: '', email: '', qty: '1' })
  const errors = useSignal({})
  const busy = useSignal(false)
  const done = useSignal(0)
  const set = (field) => (e) => (values.value = { ...values.value, [field]: e.currentTarget.value })
  const submit = async (e) => {
    e.preventDefault()
    const found = Object.fromEntries(Object.entries(RULES).map(([k, rule]) => [k, rule(values.value[k])]).filter(([, m]) => m))
    errors.value = found
    if (Object.keys(found).length) return
    busy.value = true
    try {
      done.value = (await api.order({ ...values.value, qty: Number(values.value.qty) })).id
    } catch (x) {
      if (x.status !== 422) throw x
      errors.value = x.body.errors
    } finally {
      busy.value = false
    }
  }
  const field = (name, label, type = 'text') => (
    <label>
      {label}
      <input id={name} type={type} value={values.value[name]} onInput={set(name)} />
      {errors.value[name] && (
        <span class="error" data-for={name}>
          {errors.value[name]}
        </span>
      )}
    </label>
  )
  return (
    <>
      <h1>Order</h1>
      <form novalidate onSubmit={submit}>
        {field('name', 'Name')}
        {field('email', 'Email', 'email')}
        {field('qty', 'Quantity', 'number')}
        <button id="submit" disabled={busy}>
          Place the order
        </button>
      </form>
      {done.value > 0 && <p id="done">Order #{done} placed</p>}
    </>
  )
}
