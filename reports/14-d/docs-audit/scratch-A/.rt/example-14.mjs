import { component, insert, render, signal, template } from "/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/index.js"
const tpl = template('<h1> </h1>')
function Hello(props) {
  const h1 = tpl()
  insert(h1, () => 'Hello ' + props.name)
  return h1
}
const name = signal('Ada')
render(() => component(Hello, { get name() { return name() } }), document.body)
name.set('Grace')
check(document.body.textContent, 'Hello Grace')