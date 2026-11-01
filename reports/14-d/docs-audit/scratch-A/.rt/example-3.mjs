import { signal, watch } from "/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/index.js"
const page = signal(1)
let log = ''
watch(page, (now, before) => (log += `${before}→${now} `))
page.set(2)
page.set(2)
page.set(3)
check(log, '1→2 2→3 ')