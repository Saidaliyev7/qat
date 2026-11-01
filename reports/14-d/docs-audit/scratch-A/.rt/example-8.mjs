import { component, onCleanup, onMount, render, template } from "/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/index.js"
const tpl = template('<input>')
const log = []
function Search() {
  const input = tpl()
  onMount(() => log.push('focused:' + input.isConnected))
  onCleanup(() => log.push('gone'))
  return input
}
const unmount = render(() => component(Search, {}), document.body)
unmount()
check(log.join(), 'focused:true,gone')