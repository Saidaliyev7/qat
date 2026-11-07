/**
 * Accessibility diagnostics (additions §6.1), on both surfaces (`.qx` and `.tsx`/`.jsx`). Static and
 * conservative: whatever the compiler cannot see (a dynamic child, a component, a spread) counts as
 * possibly accessible, so the checks never fire on a maybe.
 *
 * - `QX-A11Y-ALT` (error): `<img>` without `alt`.
 * - `QX-A11Y-NAME`: `<button>` / `<a href>` without an accessible name.
 * - `QX-A11Y-CLICK`: `on:click` on a non-interactive element without `role` and a keyboard handler.
 * - `QX-A11Y-LABEL`: a form control without a label (`<label>` around it, `<label for>` with its
 *   static id, `aria-label`, `aria-labelledby` or `title`).
 * - `QX-A11Y-TABINDEX`: a static `tabindex` greater than 0.
 * - `QX-FOR-KEY-FOCUS` (9c B1, D243): a `{for}` over values (no key, or `key={item}`) whose rows hold
 *   a focusable element. A row is keyed by its value, so a changed value draws the row again and the
 *   focus goes with the old one (the slider thumbs, the OTP cells of 9b). Fix-it: key by index.
 *
 * Each has a fix-it; `// qat-ignore QX-A11Y-NAME` (or `{/* qat-ignore QX-A11Y-NAME *\/}` in JSX) on
 * the line or the line above suppresses it there; `package.json#qat.lint` (`"a11y-name": "off"`)
 * configures it for the project.
 */
import { type Node, childNodes, walk } from './ast'
import type { Ctx } from './context'

/** elements with no built-in role or keyboard behavior: a click handler on them is mouse-only */
const NON_INTERACTIVE = new Set(
  'div span p li ul ol dl dt dd section article aside header footer main nav figure figcaption blockquote pre code img table thead tbody tfoot tr td th h1 h2 h3 h4 h5 h6 strong em b i small mark form fieldset canvas'.split(' '),
)
/** `<input type>`s that need no label (no value to name, or their own text) */
const UNLABELED_INPUTS = new Set(['hidden', 'submit', 'button', 'reset', 'image'])
const NAMING = ['aria-label', 'aria-labelledby', 'title']
const KEYS = ['keydown', 'keyup', 'keypress']

const tagOf = (el: Node): string | null => {
  const n = el.openingElement.name
  return n.type === 'JSXIdentifier' && /^[a-z]/.test(n.name) ? n.name : null
}
const attrName = (a: Node): string => (a.name.type === 'JSXNamespacedName' ? `${a.name.namespace.name}:${a.name.name.name}` : a.name.name)
const attr = (el: Node, name: string): Node | undefined =>
  (el.openingElement.attributes as Node[]).find((a) => a.type === 'JSXAttribute' && attrName(a).toLowerCase() === name)
/** a static attribute value (`x="…"`, `x={'…'}`, `x={3}`); undefined when absent or dynamic */
const staticValue = (a: Node | undefined): string | undefined => {
  if (!a) return undefined
  if (!a.value) return ''
  const v = a.value.type === 'JSXExpressionContainer' ? a.value.expression : a.value
  if (v.type === 'Literal' && (typeof v.value === 'string' || typeof v.value === 'number')) return String(v.value)
  if (v.type === 'TemplateLiteral' && !v.expressions.length) return v.quasis[0].value.cooked
  return undefined
}
const hasSpread = (el: Node) => (el.openingElement.attributes as Node[]).some((a) => a.type === 'JSXSpreadAttribute')

/** can `el`'s content give it a name? Text, any dynamic child, components, named images and elements */
function namedByContent(children: Node[]): boolean {
  for (const c of children) {
    if (c.type === 'JSXText') {
      if (c.value.trim()) return true
    } else if (c.type === 'JSXExpressionContainer') {
      if (c.expression.type !== 'JSXEmptyExpression') return true
    } else if (c.type === 'JSXElement') {
      const tag = tagOf(c)
      // a component, a custom element or a slot renders something the compiler cannot see
      if (!tag || tag.includes('-') || tag === 'slot' || hasSpread(c)) return true
      if (NAMING.some((k) => attr(c, k))) return true
      if (tag === 'img') {
        const alt = attr(c, 'alt')
        if (alt && staticValue(alt) !== '') return true
        continue
      }
      if (namedByContent(c.children)) return true
    } else if (c.type.startsWith('Qx')) {
      // a block: any of its branches may name the element
      if (namedByContent(blockChildren(c))) return true
    }
  }
  return false
}

function blockChildren(b: Node): Node[] {
  switch (b.type) {
    case 'QxIf':
      return b.branches.flatMap((x: Node) => x.children)
    case 'QxSwitch':
      return b.cases.flatMap((x: Node) => x.children)
    case 'QxTry':
      return [...b.children, ...b.handler]
    default:
      return b.children ?? []
  }
}

export function checkA11y(ctx: Ctx) {
  // static ids that a <label for="…"> in this file names
  const labelled = new Set<string>()
  const elements: [Node, Node[]][] = []
  const visit = (n: Node, ancestors: Node[]) => {
    if (n.type === 'JSXElement') {
      const tag = tagOf(n)
      if (tag === 'label') {
        const f = staticValue(attr(n, 'for'))
        if (f) labelled.add(f)
      }
      if (tag) elements.push([n, ancestors])
      ancestors = [...ancestors, n]
    }
    for (const c of childNodes(n)) visit(c, ancestors)
  }
  visit(ctx.program, [])

  const report = (code: string, el: Node, at: Node, args: Record<string, string>, fix?: { message: string; start: number; end: number; text: string }) => {
    if (ctx.ignored(el.start, code) || ctx.ignored(at.start, code)) return
    ctx.error(code, at, args, fix ? [{ message: fix.message, edits: [{ start: fix.start, end: fix.end, text: fix.text }] }] : undefined)
  }

  for (const [el, ancestors] of elements) {
    if (hasSpread(el)) continue
    const tag = tagOf(el)!
    const name = el.openingElement.name
    const insert = (code: string, text: string, message: string, at: Node = name) => report(code, el, at, { tag }, { message, start: name.end, end: name.end, text })
    // (an empty static name names nothing: `aria-label=""` — the fix-it's placeholder — still warns,
    // with no fix-it again, so `eslint --fix` leaves it to be filled; a dynamic one counts, 14 D)
    const named = () => NAMING.some((k) => attr(el, k) && staticValue(attr(el, k))?.trim() !== '')
    const placeholder = () => NAMING.some((k) => staticValue(attr(el, k))?.trim() === '')
    const unnamed = (code: string) => (placeholder() ? report(code, el, name, { tag }) : insert(code, ' aria-label=""', 'add aria-label="" and fill it in'))

    if (tag === 'img' && !attr(el, 'alt')) insert('QX-A11Y-ALT', ' alt=""', 'add alt="" (describe the image, or leave it empty if it is decorative)')

    if ((tag === 'button' || (tag === 'a' && attr(el, 'href'))) && !named() && !namedByContent(el.children)) unnamed('QX-A11Y-NAME')

    const click = attr(el, 'on:click')
    if (click && NON_INTERACTIVE.has(tag) && !attr(el, 'role') && !KEYS.some((k) => attr(el, 'on:' + k)))
      insert('QX-A11Y-CLICK', ' role="button" tabindex="0"', 'add role="button" tabindex="0" (and handle Enter and Space in on:keydown)', click)

    if (tag === 'input' || tag === 'select' || tag === 'textarea') {
      const type = attr(el, 'type')
      const t = staticValue(type)?.toLowerCase()
      const exempt = tag === 'input' && ((type && t === undefined) || (t !== undefined && UNLABELED_INPUTS.has(t)))
      const idAttr = attr(el, 'id')
      const id = staticValue(idAttr)
      // (a computed id is how a <label for> in another component reaches it: not checkable here; a
      // control given to a component with a `label` — <Field label="Note"><textarea /></Field> — is
      // that component's to label)
      if (!exempt && !named() && !(idAttr && id === undefined) && !(id && labelled.has(id)) && !ancestors.some((a) => tagOf(a) === 'label' || (!tagOf(a) && attr(a, 'label'))))
        unnamed('QX-A11Y-LABEL')
    }

    const tabindex = attr(el, 'tabindex')
    const ti = staticValue(tabindex)
    if (tabindex?.value && ti !== undefined && Number(ti) > 0)
      report('QX-A11Y-TABINDEX', el, tabindex, { value: ti }, { message: 'use tabindex="0" (document order)', start: tabindex.value.start, end: tabindex.value.end, text: '"0"' })
  }
}

/** elements that take the focus on their own */
const FOCUSABLE = new Set(['input', 'select', 'textarea', 'button'])

/** QX-FOR-KEY-FOCUS: a {for} over values whose rows change their own value while focusable (.qx only: .tsx has <For>) */
export function checkForKeyFocus(ctx: Ctx) {
  if (ctx.tsx) return
  const text = (n: Node) => ctx.src.slice(n.start, n.end).replace(/\s+/g, '')
  walk(ctx.program, (f) => {
    if (f.type !== 'QxFor' || f.index || f.item?.type !== 'Identifier') return
    const item: string = f.item.name
    const row = (f.children as Node[]).find((c) => c.type === 'JSXElement')
    if (!row) return
    const key = attr(row, 'key')
    const keyed = key?.value?.type === 'JSXExpressionContainer' ? key.value.expression : null
    // (keyed by something else than the value itself: an id, an index)
    if (key && !(keyed?.type === 'Identifier' && keyed.name === item)) return
    const list = text(f.iterable)
    const isItem = (n: Node | undefined) => n?.type === 'Identifier' && n.name === item
    let object = false
    let writes = false
    let focus: Node | null = null
    const names = new Set<string>()
    for (const c of f.children as Node[])
      walk(c, (n) => {
        if (n.type === 'Identifier') names.add(n.name)
        // (an object's row keeps its identity when a field changes: only plain values are re-keyed)
        if (n.type === 'MemberExpression' && isItem(n.object)) object = true
        // the row writes its own value into the list (`digits[at] = v`): a value that changes in place
        const target = n.type === 'AssignmentExpression' ? n.left : n.type === 'UpdateExpression' ? n.argument : null
        if (target?.type === 'MemberExpression' && text(target.object) === list) writes = true
        if (n.type === 'JSXElement') {
          const tag = tagOf(n)
          const focusable = tag && (FOCUSABLE.has(tag) || (tag === 'a' && attr(n, 'href')) || attr(n, 'tabindex') || attr(n, 'contenteditable'))
          if (focusable && !focus) focus = n
          // an editable control showing the value itself, edited in place
          const value = attr(n, 'value') ?? attr(n, 'bind:value')
          const shown = value?.value?.type === 'JSXExpressionContainer' ? value.value.expression : null
          if (focusable && isItem(shown) && (attr(n, 'bind:value') || attr(n, 'on:input') || attr(n, 'on:change'))) writes = true
        }
      })
    if (object || !focus || !writes) return
    const at: Node = key ?? f.item
    if (ctx.ignored(f.start, 'QX-FOR-KEY-FOCUS') || ctx.ignored(at.start, 'QX-FOR-KEY-FOCUS')) return
    const i = names.has('i') ? 'index' : 'i'
    const iterable = ctx.src.slice(f.iterable.start, f.iterable.end)
    const edits = [{ start: f.item.start, end: f.iterable.end, text: `[${i}, ${item}] of entries(${iterable})` }]
    if (key) edits.push({ start: key.start, end: key.end, text: `key={${i}}` })
    else edits.push({ start: row.openingElement.name.end, end: row.openingElement.name.end, text: ` key={${i}}` })
    ctx.error('QX-FOR-KEY-FOCUS', at, { item, what: `<${tagOf(focus!)}>` }, [{ message: `key the rows by index: {for (const [${i}, ${item}] of entries(…))}`, edits }])
  })
}
