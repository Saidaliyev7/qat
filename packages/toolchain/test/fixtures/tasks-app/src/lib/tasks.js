import { store } from '@qatjs/store'

export const tasks = store({
  name: 'tasks',
  persist: 'local',
  state: { items: [{ id: 1, title: 'Write the review', done: true, due: '' }, { id: 2, title: 'Fix the router', done: false, due: '2026-12-01' }], next: 3 },
  derived: { open: (s) => s.items.filter((t) => !t.done).length },
  actions: {
    add(s, title, due) {
      s.items.push({ id: s.next, title, done: false, due })
      s.next = s.next + 1
    },
    toggle(s, id) {
      const t = s.items.find((x) => x.id === id)
      if (t) t.done = !t.done
    },
    remove(s, id) {
      s.items = s.items.filter((x) => x.id !== id)
    },
  },
})

/** a slow "API": the task by id, or a rejection */
export const fetchTask = (id) =>
  new Promise((ok, no) => setTimeout(() => {
    const t = tasks.items().find((x) => x.id === Number(id))
    t ? ok({ ...t }) : no(new Error('No task ' + id))
  }, 30))
