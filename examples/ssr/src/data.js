// The delta-navigation pages' data (deterministic). Every call is counted in `__calls`, so a test
// sees whether the browser loaded anything itself.
const names = ['Ada Lovelace', 'Grace Hopper', 'Edsger Dijkstra', 'Barbara Liskov', 'Donald Knuth']
const count = (what) => ((globalThis.__calls ??= []).push(what), what)
const later = (v) => new Promise((r) => setTimeout(r, 20, v))

export const users = () => (count('users'), names.map((name, id) => ({ id, name })))
export const user = (id) => (count('user ' + id), later({ id: +id, name: names[id] ?? 'Nobody', email: (names[id] ?? 'nobody').split(' ')[0].toLowerCase() + '@example.org', joined: 1950 + 7 * +id }))
export const posts = (id) => (count('posts ' + id), later([1, 2, 3].map((n) => ({ id: n, title: `Note ${n} by ${names[id] ?? 'nobody'}` }))))
export const team = (id) => (count('team ' + id), later({ id: +id, title: 'Team ' + id, size: 3 + (+id % 4) }))
