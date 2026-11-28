import { For, Show, createSignal } from 'solid-js'
import { createStore } from 'solid-js/store'
import { api } from '../api.js'

const RULES = {
  name: (v) => (v.trim().length >= 2 ? '' : 'Enter your name'),
  email: (v) => (/^\S+@\S+\.\S+$/.test(v) ? '' : 'Enter an email address'),
  qty: (v) => (Number(v) >= 1 && Number(v) <= 10 ? '' : 'From 1 to 10'),
}
const FIELDS = [
  ['name', 'Name', 'text'],
  ['email', 'Email', 'email'],
  ['qty', 'Quantity', 'number'],
]

export default function Order() {
  const [values, setValues] = createStore({ name: '', email: '', qty: '1' })
  const [errors, setErrors] = createSignal({})
  const [busy, setBusy] = createSignal(false)
  const [done, setDone] = createSignal(0)
  const submit = async (e) => {
    e.preventDefault()
    const found = Object.fromEntries(Object.entries(RULES).map(([k, rule]) => [k, rule(values[k])]).filter(([, m]) => m))
    setErrors(found)
    if (Object.keys(found).length) return
    setBusy(true)
    try {
      setDone((await api.order({ ...values, qty: Number(values.qty) })).id)
    } catch (x) {
      if (x.status !== 422) throw x
      setErrors(x.body.errors)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <h1>Order</h1>
      <form novalidate onSubmit={submit}>
        <For each={FIELDS}>
          {([name, label, type]) => (
            <label>
              {label}
              <input id={name} type={type} value={values[name]} onInput={(e) => setValues(name, e.currentTarget.value)} />
              <Show when={errors()[name]}>
                <span class="error" data-for={name}>
                  {errors()[name]}
                </span>
              </Show>
            </label>
          )}
        </For>
        <button id="submit" disabled={busy()}>
          Place the order
        </button>
      </form>
      <Show when={done() > 0}>
        <p id="done">Order #{done()} placed</p>
      </Show>
    </>
  )
}
