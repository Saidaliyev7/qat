const json = async (res) => {
  const body = await res.json()
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status, body })
  return body
}
export const api = {
  items: ({ signal } = {}) => fetch('/api/items', { signal }).then(json),
  item: (id, { signal } = {}) => fetch(`/api/items/${id}`, { signal }).then(json),
  order: (order) => fetch('/api/orders', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(order) }).then(json),
}
