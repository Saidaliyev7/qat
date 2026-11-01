import { For, If } from 'qat'
import './Summary.css' with { scope: 'component' }

function Summary({ items, total, highlight }) {
  return (
    <aside class="box" style={{ '--box-0': (highlight) ? '#fffbe6' : 'white' }}>
      <If when={items.length === 0}><p class="empty">Your cart is empty</p></If>
      <For each={items} key={(item) => item.id}>{(item) => <p class="row" style={{ '--row-0': (undefined) ? 700 : 400 }}>
          <span>{item().name} × {item().qty}</span>
          <span>${item().price * item().qty}</span>
        </p>}</For>
      <p class="row" style={{ '--row-0': (true) ? 700 : 400 }}>
        <span>Total</span>
        <span>${total}</span>
      </p>
    </aside>
  )
}

export default Summary
