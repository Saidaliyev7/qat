import { effect, signal, untrack } from "/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/index.js"
const a = signal(1)
const b = signal(1)
let runs = 0
effect(() => (a(), untrack(b), runs++))
b.set(2)
check(runs, 1)