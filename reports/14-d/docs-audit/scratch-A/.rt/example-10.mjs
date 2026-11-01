import { effect, onError, signal } from "/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/index.js"
const seen = []
onError((e) => seen.push(e.message))
const log = console.error
console.error = () => {}
const n = signal(0)
effect(() => {
  if (n() === 1) throw new Error('bad state')
})
n.set(1)
console.error = log
onError(() => {})
check(seen.join(), 'bad state')