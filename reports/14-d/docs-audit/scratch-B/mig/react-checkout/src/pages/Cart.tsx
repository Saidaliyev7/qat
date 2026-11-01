import { For, derived, state } from 'qat'
import { cart } from "../store/cart.js"
import Input from "../components/Input.tsx"
import { useDebounce } from "../hooks/useDebounce.js"

function reducer(stateValue, action) {
  switch (action.type) {
    case 'filter':
      return { ...stateValue, filter: action.value }
    default:
      return stateValue
  }
}

export default function Cart() {
  const items = cart.items
  const remove = cart.remove
  const stateValue = state({ filter: '' })
  const dispatch = (action: any) => stateValue.set(reducer(stateValue(), action))
  const filter = useDebounce(() => stateValue().filter, () => 200)
  return (
    <section>
      <Input label="Filter" value={stateValue().filter} onChange={(v) => dispatch({ type: 'filter', value: v })} />
      <ul>
        <For each={items()
          .filter((i) => i.name.includes(filter()))}>{(item, index) => [<li>{(`${index() + 1}. ${item.name}`)}</li>, <li><button onClick={() => remove(item.id)}>remove</button></li>]}</For>
      </ul>
      <a href="/checkout">Checkout</a>
    </section>
  )
}
