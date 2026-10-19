import React, { useReducer, Fragment } from 'react'
import { Link } from 'react-router-dom'
import { useCart } from '../store/cart'
import Input from '../components/Input'
import { useDebounce } from '../hooks/useDebounce'

function reducer(state, action) {
  switch (action.type) {
    case 'filter':
      return { ...state, filter: action.value }
    default:
      return state
  }
}

export default function Cart() {
  const items = useCart((s) => s.items)
  const remove = useCart((s) => s.remove)
  const [state, dispatch] = useReducer(reducer, { filter: '' })
  const filter = useDebounce(state.filter, 200)
  return (
    <section>
      <Input label="Filter" value={state.filter} onChange={(v) => dispatch({ type: 'filter', value: v })} />
      <ul>
        {items
          .filter((i) => i.name.includes(filter))
          .map((item, index) => {
            const label = `${index + 1}. ${item.name}`
            return (
              <Fragment key={item.id}>
                <li>{label}</li>
                <li><button onClick={() => remove(item.id)}>remove</button></li>
              </Fragment>
            )
          })}
      </ul>
      <Link to="/checkout">Checkout</Link>
    </section>
  )
}
