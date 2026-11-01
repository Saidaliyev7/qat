import { effect, signal } from "/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/index.js"
const title = signal('Home')
const seen = []
const stop = effect(() => {
  seen.push(title())
  return () => seen.push('cleanup')
})
title.set('About')
stop()
check(seen.join(), 'Home,cleanup,About,cleanup')