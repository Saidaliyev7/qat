import { If, derived, effect, inject, load, mount, state } from 'qat'
import { navigate, params, query } from '@qat/router'
import './Checkout.css' with { scope: 'component' }
import { cart } from "../store/cart.js"
import { fetchShipping, placeOrder } from "../api/client.js"
import Summary from "../components/Summary.tsx"
import { ThemeContext } from "../theme.js"

// TODO:qat styled Button: ${(p) => (p.disabled ? '#999' : p.theme.primary)} reads the theme — bound as --button-0, set its value by hand
// TODO:qat original styled template:
// styled.button`
//   padding: 8px 16px;
//   color: white;
//   background: ${(p) => (p.disabled ? '#999' : p.theme.primary)};
// `

export default function Checkout() {
  const routeParams = params()

  const theme = inject(ThemeContext) ?? ThemeContext.default
  const items = cart.items
  const total = cart.total
  const clear = cart.clear
  const name = state('')
  const email = state('')
  const country = state(query('country', '')() || 'DE')
  const agree = state(false)
  const attempts = state(0)
  let nameInput: any

  const shippingQuery = load(() => fetchShipping(country()), { key: () => ['shipping', country()] })

  const orderPending = state(false)
  const order = {
    async mutate(vars?: any) {
      orderPending.set(true)
      try {
        const result = await (placeOrder)(vars);
        (() => {
      clear()
      navigate('/done')
    })(result, vars);
        return result
      } finally {
        orderPending.set(false)
      }
    },
  }

  const grandTotal = derived(() => total() + (shippingQuery.data()?.price ?? 0))
  const valid = derived(() => name().length > 1 && email().includes('@') && agree())

  mount(() => {
    nameInput.focus()
  })

  effect(() => {
    document.title = `Checkout (${items().length})`
  })

  const submit = (e) => {
      e.preventDefault()
      attempts.set((n) => n + 1)
      if (!valid()) return
      order.mutate({ name: name(), email: email(), country: country(), items: items() })
    }

  return (
    [
<h1>Checkout <If when={routeParams.step}><small>step {routeParams.step}</small></If></h1>,
<form class="form" onSubmit={submit}>
        <label for="name">Name</label>
        <input bind:value={name} id="name" ref={nameInput} />
        <label for="email">Email</label>
        <input bind:value={email} id="email" type="email" />
        <select bind:value={country} aria-label="Country">
          <option value="DE">Germany</option>
          <option value="FR">France</option>
        </select>
        <label class="agree">
          <input bind:checked={agree} type="checkbox" /> I agree
        </label>
        <If when={shippingQuery.loading()} fallback={<p class="shipping">Shipping: ${shippingQuery.data().price}</p>}><p>Loading shipping…</p></If>
        <If when={shippingQuery.error()}><p class="error">{shippingQuery.error().message}</p></If>
        <If when={attempts() > 0 && !valid()}><p class="error">Please fill in the form</p></If>
        <button class="button" disabled={!valid() || orderPending()} type="submit" style={{ '--button-0': undefined /* TODO:qat (p) => (p.disabled ? '#999' : p.theme.primary) */ }}>
          Pay ${grandTotal()}
        </button>
      </form>,
<Summary items={items()} total={grandTotal()} highlight={theme.highlight} />,
<a href="/cart" class="back">Back to cart</a>,
]
  )
}
