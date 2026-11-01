// A fake API: an in-memory list behind a delay, abortable like fetch.
let todos = [
  { id: 1, title: 'Read the Qat docs', done: true },
  { id: 2, title: 'Build a todo app', done: false },
]
let next = 3

function later(value, ms = 300, signal) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => resolve(structuredClone(value)), ms)
    signal?.addEventListener('abort', () => {
      clearTimeout(t)
      reject(new DOMException('aborted', 'AbortError'))
    })
  })
}

export const api = {
  list: (signal) => later(todos, 300, signal),
  add: (title) => {
    const todo = { id: next++, title, done: false }
    todos = [...todos, todo]
    return later(todo, 200)
  },
  toggle: (id) => {
    todos = todos.map((t) => (t.id === id ? { ...t, done: !t.done } : t))
    return later(todos.find((t) => t.id === id), 100)
  },
  remove: (id) => {
    todos = todos.filter((t) => t.id !== id)
    return later(true, 100)
  },
  stats: (signal) => later({ total: todos.length, done: todos.filter((t) => t.done).length }, 200, signal),
}

// Used by the race components in reports/14-d/races/.
export const extra = {
  search: (q) => later(todos.filter((t) => t.title.toLowerCase().includes(q.toLowerCase())), 150),
  rename: (id, title) => later({ id, title }, 150),
  savePrefs: (lang) => later(lang, 100),
  page: (n) => later(todos.slice((n - 1) * 2, n * 2), 100),
}
