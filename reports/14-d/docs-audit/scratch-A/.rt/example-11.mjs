import { onError, report } from "/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/index.js"
const seen = []
onError((e) => seen.push(e))
const log = console.error
console.error = () => {}
report('lost connection')
console.error = log
onError(() => {})
check(seen.join(), 'lost connection')