import { effect } from "/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/index.js"
import { deep, raw } from "/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/deep.js"
import "/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/deep-collections.js" // Map/Set support; .qx files get it automatically
const cart = deep({ items: [], tags: new Set() })
let count = 0
effect(() => (count = cart.items.length + cart.tags.size))
cart.items.push({ sku: 'A1' })
cart.tags.add('gift')
check(count, 2)
check(structuredClone(raw(cart)).items[0].sku, 'A1')