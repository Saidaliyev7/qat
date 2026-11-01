import { render } from "/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/index.js"
import { tryCatch } from "/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/boundary.js"
render(
  () => tryCatch(() => JSON.parse('{oops'), (err) => 'Could not load: ' + err().name),
  document.body,
)
check(document.body.textContent, 'Could not load: SyntaxError')