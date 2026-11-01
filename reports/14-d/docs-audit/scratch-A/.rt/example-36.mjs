import { deep } from "/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/deep.js"
import { scenario } from "/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/scenario.js"

const orders = deep([{ id: '7', status: 'New' }])
const s = scenario({ name: 'Try' })
s.of(orders, 'orders')[0].status = 'On the way'
check(orders[0].status, 'New')
check(s.diff()[0].path, 'orders[7].status')