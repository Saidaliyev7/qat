// The demo has no backend: the sample's two API calls answer locally, after a short delay, so the
// page renders the same way under `vite preview` and `qatjs preview`.
const later = (value, ms = 50) => new Promise((resolve) => setTimeout(() => resolve(value), ms))

export async function fetchShipping(country) {
  return later({ country, price: country === 'DE' ? 5 : 9 })
}
export async function placeOrder(order) {
  return later({ id: Date.now(), ...order })
}
