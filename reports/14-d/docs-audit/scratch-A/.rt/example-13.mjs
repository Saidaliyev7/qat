import { effect, selector, signal } from "/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/index.js"
const selected = signal(1)
const isSelected = selector(selected)
let runs = 0
for (const id of [1, 2, 3]) effect(() => (isSelected(id), runs++))
selected.set(2)
check(runs, 5) // 3 initial runs + ids 1 and 2