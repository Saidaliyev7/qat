import { list, render, signal } from "/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/index.js"
const todos = signal([{ id: 1, text: 'milk' }, { id: 2, text: 'eggs' }])
render(() => list(todos, (todo, i) => () => `${i() + 1}. ${todo().text} `, (t) => t.id), document.body)
todos.set([{ id: 2, text: 'eggs' }, { id: 1, text: 'oat milk' }])
check(document.body.textContent, '1. eggs 2. oat milk ')