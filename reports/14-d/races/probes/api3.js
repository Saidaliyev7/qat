// Probe: a fetch-based call.
export const fapi = {
  add: (title) => fetch('/api/todos', { method: 'POST', body: JSON.stringify({ title }) }).then((r) => r.json()),
}
