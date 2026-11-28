export const ssr = false
import { error } from '@sveltejs/kit'

export const load = async ({ fetch, params }) => {
  const res = await fetch(`/api/items/${params.id}`)
  if (!res.ok) error(404, 'Not found')
  return { item: await res.json() }
}
