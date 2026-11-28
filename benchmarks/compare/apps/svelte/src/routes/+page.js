
export const load = async ({ fetch }) => ({ items: await fetch('/api/items').then((r) => r.json()) })
