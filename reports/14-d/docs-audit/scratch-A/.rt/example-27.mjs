import { insert, on, template } from "/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/index.js"
import { define } from "/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/packages/qat/dist/element.js"
const tpl = template('<button> </button>')
function LikeButton(props) {
  const b = tpl()
  insert(b, () => '♥ ' + props.label)
  // what `emit('like', { label }, { bubbles: true })` compiles to
  on(b, 'click', () => props['on:like']?.apply({ bubbles: true }, [{ label: props.label }]))
  return b
}
define('like-button', LikeButton, { props: ['label'] })
document.body.innerHTML = '<like-button label="Qat"></like-button>'
let liked
document.body.addEventListener('like', (e) => (liked = e.detail.label))
document.querySelector('like-button button').click()
check(liked, 'Qat')