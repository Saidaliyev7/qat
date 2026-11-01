export async function fetchShipping(country) {
  const r = await fetch(`/api/shipping?country=${country}`)
  return r.json()
}
export async function placeOrder(order) {
  const r = await fetch('/api/orders', { method: 'POST', body: JSON.stringify(order) })
  if (!r.ok) throw new Error('order failed')
  return r.json()
}
