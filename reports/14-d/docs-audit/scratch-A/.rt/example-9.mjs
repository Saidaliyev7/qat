import { component, inject, provide, render } from "/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/index.js"
const Theme = Symbol('theme')
let seen
const Button = () => ((seen = inject(Theme, 'light')), document.createElement('button'))
const App = () => (provide(Theme, 'dark'), component(Button, {}))
render(() => component(App, {}), document.body)
check(seen, 'dark')