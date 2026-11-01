import { dom, insert, setRenderer, signal, template } from "/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/index.js"
const writes = []
setRenderer({ ...dom, setText: (node, value) => (writes.push(value), dom.setText(node, value)) })
const label = signal('draft')
insert(template('<i> </i>')(), label)
label.set('sent')
setRenderer(dom)
check(writes.join(), 'draft,sent')