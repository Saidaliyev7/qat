export interface Item {
  id: number
  name: string
  city: string
  price: number
  stock: number
  about?: string
}
const json = async (res: Response) => {
  const body = await res.json()
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status, body })
  return body
}
export const api = {
  items: (signal?: AbortSignal): Promise<Item[]> => fetch('/api/items', { signal }).then(json),
  item: (id: string, signal?: AbortSignal): Promise<Item> => fetch(`/api/items/${id}`, { signal }).then(json),
  order: (order: object): Promise<{ id: number }> => fetch('/api/orders', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(order) }).then(json),
}
