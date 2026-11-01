import { render } from "/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/index.js"
const unmount = render(() => 'hi', document.body)
check(document.body.textContent, 'hi')
unmount()
check(document.body.textContent, '')