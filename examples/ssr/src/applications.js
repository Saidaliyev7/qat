// The applications the permit form files (the example has no database): numbered where the handler
// runs — on the server for a submit without JavaScript, in the browser with it. The receipt's URL
// carries what was filed, so the receipt page shows the same wherever its route load runs: with
// JavaScript, a navigation to a server-rendered page asks the server for its data (delta
// navigation), and the server never saw what the browser filed.
let filed = 0

export const applications = {
  /** file one: where its receipt is (its reference number first) */
  add: async ({ name, permit, age }) => `/apply/done?${new URLSearchParams({ id: String(++filed), name, permit, age })}`,
  /** the receipt a URL describes */
  get: (query) => (query.get('id') ? { name: query.get('name'), permit: query.get('permit'), age: Number(query.get('age')) } : null),
}
