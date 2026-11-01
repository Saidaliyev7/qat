import { signal } from "/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/index.js"
import { mergeProps, splitProps } from "/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/props.js"
const title = signal('a')
const merged = mergeProps({ id: 1, title: 'x' }, { get title() { return title() } })
title.set('b')
const [own, rest] = splitProps(merged, ['id'])
check(merged.title + own.id + Object.keys(rest).join(), 'b1title')