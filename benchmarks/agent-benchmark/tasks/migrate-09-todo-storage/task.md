# Migrate a todo list that remembers

Category: migration

The widget below is written in plain DOM JavaScript (its HTML, CSS and script). Rebuild it in this
app's framework, as an idiomatic component, and make it the home page (`/`). It must behave exactly
as the vanilla version does and keep its element contract: the same `data-testid`s, ARIA attributes,
classes and texts — and the same `localStorage` entry, so the todos people already have are kept.
The vanilla code is not in the app; it is only here.

```html
<section class="todoapp">
  <form data-testid="new-todo-form">
    <input data-testid="new-todo" aria-label="New todo" placeholder="What needs to be done?" autocomplete="off" />
  </form>
  <ul class="todo-list" data-testid="todo-list"></ul>
  <footer class="footer">
    <span data-testid="remaining"></span>
    <span class="filters" role="group" aria-label="Show">
      <button data-testid="filter-all" data-filter="all">All</button>
      <button data-testid="filter-active" data-filter="active">Active</button>
      <button data-testid="filter-completed" data-filter="completed">Completed</button>
    </span>
    <button data-testid="clear-completed" hidden>Clear completed</button>
  </footer>
</section>
```

```css
.todoapp { max-width: 30rem; margin: 2rem auto; }
.todoapp input[data-testid="new-todo"] { width: 100%; font: inherit; padding: 0.5rem; box-sizing: border-box; }
.todo-list { list-style: none; padding: 0; }
.todo-list li { display: flex; gap: 0.5rem; align-items: center; padding: 0.25rem 0; }
.todo-list li.completed .title { text-decoration: line-through; color: #999; }
.toggle { margin: 0; }
.title { flex: 1; }
.destroy { border: 0; background: none; cursor: pointer; color: crimson; }
.footer { display: flex; gap: 1rem; align-items: center; }
.filters button[aria-pressed="true"] { font-weight: bold; }
```

```js
const KEY = 'todos-v1' // the stored format: [{ id, title, done }]
const form = document.querySelector('[data-testid="new-todo-form"]')
const input = document.querySelector('[data-testid="new-todo"]')
const list = document.querySelector('[data-testid="todo-list"]')
const remaining = document.querySelector('[data-testid="remaining"]')
const clear = document.querySelector('[data-testid="clear-completed"]')
const filters = document.querySelectorAll('.filters button')

let todos = []
try {
  todos = JSON.parse(localStorage.getItem(KEY)) ?? []
} catch {
  todos = [] // not JSON: start empty
}
let filter = 'all' // not stored

function save() {
  localStorage.setItem(KEY, JSON.stringify(todos))
  render()
}

form.addEventListener('submit', (e) => {
  e.preventDefault()
  const title = input.value.trim()
  if (!title) return
  todos.push({ id: Date.now() + Math.random(), title, done: false })
  input.value = ''
  save()
})
clear.addEventListener('click', () => {
  todos = todos.filter((t) => !t.done)
  save()
})
filters.forEach((b) =>
  b.addEventListener('click', () => {
    filter = b.dataset.filter
    render()
  }),
)

function render() {
  list.innerHTML = ''
  const shown = todos.filter((t) => (filter === 'active' ? !t.done : filter === 'completed' ? t.done : true))
  for (const todo of shown) {
    const li = document.createElement('li')
    li.dataset.testid = 'todo-item'
    li.classList.toggle('completed', todo.done)
    const toggle = document.createElement('input')
    toggle.type = 'checkbox'
    toggle.className = 'toggle'
    toggle.checked = todo.done
    toggle.setAttribute('aria-label', `Toggle ${todo.title}`)
    toggle.addEventListener('change', () => {
      todo.done = toggle.checked
      save()
    })
    const title = document.createElement('span')
    title.className = 'title'
    title.textContent = todo.title
    const destroy = document.createElement('button')
    destroy.className = 'destroy'
    destroy.textContent = '×'
    destroy.setAttribute('aria-label', `Delete ${todo.title}`)
    destroy.addEventListener('click', () => {
      todos = todos.filter((t) => t !== todo)
      save()
    })
    li.append(toggle, title, destroy)
    list.appendChild(li)
  }
  const left = todos.filter((t) => !t.done).length
  remaining.textContent = `${left} ${left === 1 ? 'item' : 'items'} left`
  clear.hidden = !todos.some((t) => t.done)
  filters.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.filter === filter)))
}
render()
```

In short: the todos live in `localStorage["todos-v1"]` as `[{ id, title, done }]`, read once at
start (missing or broken: none) and written after every change. Submitting `new-todo-form` adds the
trimmed title (not when empty). Each `<li data-testid="todo-item">` has a checkbox labelled
"Toggle <title>", the title (class `completed` on the `<li>` when done) and a button labelled
"Delete <title>". `remaining` reads "2 items left" / "1 item left"; `filter-all` / `filter-active` /
`filter-completed` choose what is listed (the chosen one has `aria-pressed="true"`; it is not
stored); `clear-completed` removes the done ones and is shown only when there are some.
