import { branch, render, signal, template } from "/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/index.js"
import { fade, transition } from "/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/transitions.js"
const tpl = template('<p>saved</p>')
const show = signal(true)
render(() => branch(() => (show() ? 0 : -1), [() => {
  const p = tpl()
  transition(p, fade, { duration: 150 })
  return p
}]), document.body)
check(document.body.textContent, 'saved')