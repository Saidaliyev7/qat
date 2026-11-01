import { getOwner, onCleanup, root, runWithOwner } from "/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/index.js"
let cleaned = false
const dispose = root((d) => {
  const owner = getOwner()
  queueMicrotask(() => runWithOwner(owner, () => onCleanup(() => (cleaned = true))))
  return d
})
await Promise.resolve()
dispose()
check(cleaned, true)