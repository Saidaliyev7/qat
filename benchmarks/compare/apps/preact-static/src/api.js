const json = async (res) => {
  const body = await res.json()
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status, body })
  return body
}
// (at build there is no page to be relative to: the API's origin is the build's to say)
const at = typeof document === 'undefined' ? import.meta.env.VITE_API_ORIGIN : ''
export const api = {
  items: ({ signal } = {}) => fetch(at + '/api/items', { signal }).then(json),
  item: (id, { signal } = {}) => fetch(`/api/items/${id}`, { signal }).then(json),
  order: (order) => fetch('/api/orders', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(order) }).then(json),
}
