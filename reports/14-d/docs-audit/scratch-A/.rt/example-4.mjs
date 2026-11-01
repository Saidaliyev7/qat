import { batch, effect, signal } from "/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/index.js"
const first = signal('Ada')
const last = signal('Lovelace')
let runs = 0
effect(() => (first(), last(), runs++))
batch(() => {
  first.set('Grace')
  last.set('Hopper')
})
check(runs, 2)