import { branch, render, signal } from "/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/index.js"
const user = signal(null)
render(() => branch(() => (user() ? 0 : 1), [() => 'Hi ' + user(), () => 'Sign in']), document.body)
user.set('Ada')
check(document.body.textContent, 'Hi Ada')