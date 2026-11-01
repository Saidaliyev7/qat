import { SIG, computed, signal, u } from "/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/index.js"
const theme = signal('dark')
check(u(theme), 'dark')
check(u('light'), 'light')
check(typeof computed(() => 1)[SIG], 'object')