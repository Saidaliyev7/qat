import React, { useState, useEffect, useMemo, useCallback, useRef, useContext } from 'react'
import { useNavigate, useParams, useSearchParams, Link } from 'react-router-dom'
import { useQuery, useMutation } from '@tanstack/react-query'
import styled from 'styled-components'
import { useCart } from '../store/cart'
import { fetchShipping, placeOrder } from '../api/client'
import Summary from '../components/Summary'
import { ThemeContext } from '../theme'

const Form = styled.form`
  display: grid;
  gap: 12px;
  max-width: 420px;
`

const Button = styled.button`
  padding: 8px 16px;
  color: white;
  background: ${(p) => (p.disabled ? '#999' : p.theme.primary)};
`

export default function Checkout() {
  const { step } = useParams()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const theme = useContext(ThemeContext)
  const items = useCart((s) => s.items)
  const total = useCart((s) => s.total())
  const clear = useCart((s) => s.clear)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [country, setCountry] = useState(searchParams.get('country') || 'DE')
  const [agree, setAgree] = useState(false)
  const [attempts, setAttempts] = useState(0)
  const nameInput = useRef(null)

  const { data: shipping, isLoading, error } = useQuery({
    queryKey: ['shipping', country],
    queryFn: () => fetchShipping(country),
  })

  const order = useMutation({
    mutationFn: placeOrder,
    onSuccess: () => {
      clear()
      navigate('/done')
    },
  })

  const grandTotal = useMemo(() => total + (shipping?.price ?? 0), [total, shipping])
  const valid = useMemo(() => name.length > 1 && email.includes('@') && agree, [name, email, agree])

  useEffect(() => {
    nameInput.current.focus()
  }, [])

  useEffect(() => {
    document.title = `Checkout (${items.length})`
  }, [items])

  const submit = useCallback(
    (e) => {
      e.preventDefault()
      setAttempts((n) => n + 1)
      if (!valid) return
      order.mutate({ name, email, country, items })
    },
    [valid, name, email, country, items],
  )

  return (
    <>
      <h1>Checkout {step && <small>step {step}</small>}</h1>
      <Form onSubmit={submit}>
        <label htmlFor="name">Name</label>
        <input id="name" ref={nameInput} value={name} onChange={(e) => setName(e.target.value)} />
        <label htmlFor="email">Email</label>
        <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <select aria-label="Country" value={country} onChange={(e) => setCountry(e.target.value)}>
          <option value="DE">Germany</option>
          <option value="FR">France</option>
        </select>
        <label className="agree">
          <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> I agree
        </label>
        {isLoading ? <p>Loading shipping…</p> : <p className="shipping">Shipping: ${shipping.price}</p>}
        {error && <p className="error">{error.message}</p>}
        {attempts > 0 && !valid && <p className="error">Please fill in the form</p>}
        <Button disabled={!valid || order.isPending} type="submit">
          Pay ${grandTotal}
        </Button>
      </Form>
      <Summary items={items} total={grandTotal} highlight={theme.highlight} />
      <Link to="/cart" className="back">Back to cart</Link>
    </>
  )
}
