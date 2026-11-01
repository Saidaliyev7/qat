import { component, onMount, root, template } from "/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/index.js"
import { hold } from "/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/schedule.js"
let log = ''
const [node, commit] = root(() => hold(() => component(() => (onMount(() => (log = 'mount')), template('<p>')()), {})))
document.body.append(node)
check(log, '')
commit()
check(log, 'mount')