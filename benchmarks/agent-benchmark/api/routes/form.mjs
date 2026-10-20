// Endpoints of the form-* tasks, all under /api/form/. State lives in `store.form` (reset by /api/reset).
const countries = [
  { code: 'FR', name: 'France' },
  { code: 'JP', name: 'Japan' },
  { code: 'BR', name: 'Brazil' },
]
const cities = { FR: ['Paris', 'Lyon', 'Marseille'], JP: ['Tokyo', 'Osaka', 'Kyoto', 'Sapporo'], BR: ['São Paulo', 'Rio de Janeiro'] }
// France answers slowly and Japan fast: a stale answer arriving last is how form-05 tells a race apart
const cityDelay = { FR: 700, JP: 50, BR: 100 }
const takenEmails = ['ada@example.com', 'grace@example.com']

/** @param {import('node:http').IncomingMessage} req @param {URL} url */
export async function handle(req, url, body, send, store) {
  const p = url.pathname
  if (!p.startsWith('/api/form/')) return false
  const s = (store.form ??= { profile: { name: 'Ada Lovelace', bio: 'Wrote the first program.' }, accounts: [], orders: [] })
  const m = req.method

  if (p === '/api/form/countries' && m === 'GET') return send(200, countries), true
  if (p === '/api/form/cities' && m === 'GET') {
    const c = url.searchParams.get('country') ?? ''
    return send(cities[c] ? 200 : 404, cities[c] ?? { error: 'unknown country' }, cityDelay[c] ?? 0), true
  }
  // form-10: an email already registered is rejected with the field it concerns
  if (p === '/api/form/register' && m === 'POST') {
    const email = String(body?.email ?? '').trim().toLowerCase()
    if (takenEmails.includes(email) || s.accounts.includes(email)) return send(409, { field: 'email', error: 'That email is already registered' }, 300), true
    s.accounts.push(email)
    return send(201, { id: s.accounts.length, email }, 300), true
  }
  // form-12: one profile, read and saved whole
  if (p === '/api/form/profile' && m === 'GET') return send(200, s.profile, 150), true
  if (p === '/api/form/profile' && m === 'PUT') {
    s.profile = { name: String(body?.name ?? ''), bio: String(body?.bio ?? '') }
    return send(200, s.profile, 200), true
  }
  // form-04: the wizard's order
  if (p === '/api/form/orders' && m === 'POST') {
    const order = { id: s.orders.length + 1, name: String(body?.name ?? ''), email: String(body?.email ?? ''), city: String(body?.city ?? ''), zip: String(body?.zip ?? '') }
    s.orders.push(order)
    return send(201, order, 100), true
  }
  return false
}
