import { component, render, signal } from "/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/index.js"
import { Dynamic } from "/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/dynamic.js"
const tag = signal('h2')
render(() => component(Dynamic, { get tag() { return tag() }, children: () => 'Title' }), document.body)
tag.set('h3')
check(document.body.innerHTML.replace(/<!---->/g, ''), '<h3>Title</h3>')