// The corpus's API: each function is replaced by explore()'s controllable calls.
export const api = {
  save: async (body) => ({ ok: true, body }),
  get: async (q) => ({ items: [], q }),
  search: async (q) => [q],
  pay: async (body) => ({ id: 'A1', body }),
  remove: async (id) => ({ id }),
  refresh: async () => ({ token: 't2' }),
}
