import { dynamic, insert, render, signal, template } from "/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/index.js"
const who = signal('world')
const h1 = template('<h1></h1>')()
insert(h1, () => 'Hello, ' + who())
render(() => [h1, dynamic(() => who().length)], document.body)
who.set('Qat')
check(document.body.textContent, 'Hello, Qat3')