import { reveal, secret } from "/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/secret.js"

const t = secret('abc')
check(JSON.stringify({ t }), '{"t":"[secret]"}')
check(reveal(t), 'abc')