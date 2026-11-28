import { browser } from '$app/environment'

export const prerender = true
// (at build there is no page to be relative to: the API's origin is the build's to say)
export const load = async ({ fetch }) => ({ items: await fetch((browser ? '' : import.meta.env.VITE_API_ORIGIN) + '/api/items').then((r) => r.json()) })
