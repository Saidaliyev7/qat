// The cart, written in standard .tsx (additions §3): explicit reads, control-flow components.
import { For, If } from 'qat'
import { Head } from '@qat/head'
import { cart } from '../stores/cart.js'
import { to } from '../routes.js'

export default function Cart() {
  return (
    <section class="cart">
      <Head>
        <title>Cart · Qat Shop</title>
      </Head>
      <h1>Cart</h1>
      <If when={cart.count() > 0} fallback={<p class="empty">Your cart is empty.</p>}>
        <ul class="lines">
          <For each={cart.items()} key={(line) => line.id}>
            {(line) => (
              <li>
                {line().name} × {line().qty} <button class="remove" on:click={() => cart.remove(line().id)}>Remove</button>
              </li>
            )}
          </For>
        </ul>
        <p class="total">Total: ${cart.total()}</p>
        <a class="btn" href={to.checkout()}>Checkout</a>
      </If>
    </section>
  )
}
