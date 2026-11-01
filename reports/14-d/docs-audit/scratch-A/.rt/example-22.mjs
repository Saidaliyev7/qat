import { component, render, signal, template } from "/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/index.js"
import { keepBranch } from "/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/keep.js"
const tab = signal(0)
const tpl = template('<input>')
let input
render(() => keepBranch(tab, [() => (input = tpl()), () => 'settings']), document.body)
input.value = 'draft'
tab.set(1)
tab.set(0)
check(document.querySelector('input').value, 'draft')