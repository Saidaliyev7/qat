import { on, template } from "/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/index.js"
const button = template('<button></button>')()
document.body.append(button)
let clicks = 0
on(button, 'click', () => clicks++)
button.click()
check(clicks, 1)