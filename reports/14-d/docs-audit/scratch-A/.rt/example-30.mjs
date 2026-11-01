import { component, render, template } from "/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/index.js"
import { Portal } from "/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/portal.js"
const box = template('<div id="modals"></div>')()
document.body.append(box)
render(() => component(Portal, { to: '#modals', children: () => 'hello' }), document.body)
check(box.textContent, 'hello')