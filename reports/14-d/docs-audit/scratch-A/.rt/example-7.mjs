import { effect, root, signal } from "/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/index.js"
const s = signal(0)
let runs = 0
const dispose = root((d) => {
  effect(() => (s(), runs++))
  return d
})
dispose()
s.set(1)
check(runs, 1)