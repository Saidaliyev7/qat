import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { api } from '../api.js'

export default function Order() {
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({ defaultValues: { name: '', email: '', qty: 1 } })
  const [done, setDone] = useState(0)
  const place = async (values) => {
    try {
      setDone((await api.order(values)).id)
    } catch (e) {
      if (e.status !== 422) throw e
      for (const [field, message] of Object.entries(e.body.errors)) setError(field, { message })
    }
  }
  return (
    <>
      <h1>Order</h1>
      <form noValidate onSubmit={handleSubmit(place)}>
        <label>
          Name
          <input id="name" {...register('name', { required: 'Enter your name', minLength: { value: 2, message: 'Enter your name' } })} />
          {errors.name && (
            <span className="error" data-for="name">
              {errors.name.message}
            </span>
          )}
        </label>
        <label>
          Email
          <input id="email" type="email" {...register('email', { required: 'Enter an email address', pattern: { value: /^\S+@\S+\.\S+$/, message: 'Enter an email address' } })} />
          {errors.email && (
            <span className="error" data-for="email">
              {errors.email.message}
            </span>
          )}
        </label>
        <label>
          Quantity
          <input id="qty" type="number" {...register('qty', { valueAsNumber: true, required: 'From 1 to 10', min: { value: 1, message: 'From 1 to 10' }, max: { value: 10, message: 'From 1 to 10' } })} />
          {errors.qty && (
            <span className="error" data-for="qty">
              {errors.qty.message}
            </span>
          )}
        </label>
        <button id="submit" disabled={isSubmitting}>
          Place the order
        </button>
      </form>
      {done > 0 && <p id="done">Order #{done} placed</p>}
    </>
  )
}
