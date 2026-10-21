// The applications the permit form files (the example has no database): kept in memory where the
// handler runs — on the server for a submit without JavaScript, in the browser with it.
const list = []

export const applications = {
  /** file one; its reference number */
  add: async (values) => list.push({ ...values, at: Date.now() }),
  /** by reference number */
  get: async (id) => list[Number(id) - 1] ?? null,
}
