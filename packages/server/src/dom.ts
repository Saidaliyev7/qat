// SPDX-License-Identifier: MIT
/**
 * Light DOM-shaped nodes for the string renderer: what compiled code and the runtime read and write
 * (`firstChild/nextSibling/parentNode`, attributes, `classList`, `style`, `textContent`,
 * `cloneNode`), a parser that agrees with the browser's `<template>` parse for compiler output,
 * and the HTML serializer (see DESIGN.md §1).
 */

export const ELEMENT = 1
export const TEXT = 3
export const COMMENT = 8
export const FRAGMENT = 11

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'])
const RAW = new Set(['script', 'style'])
const RCDATA = new Set(['textarea', 'title'])
/** properties written to an attribute of another name */
const ATTR: Record<string, string> = { className: 'class', htmlFor: 'for', tabIndex: 'tabindex', readOnly: 'readonly', noValidate: 'novalidate', autofocus: 'autofocus', maxLength: 'maxlength', minLength: 'minlength', colSpan: 'colspan', rowSpan: 'rowspan', contentEditable: 'contenteditable', spellcheck: 'spellcheck', ariaLabel: 'aria-label' }
/** properties that are an attribute of the same name */
const SAME = new Set(['id', 'title', 'lang', 'dir', 'hidden', 'checked', 'selected', 'disabled', 'required', 'multiple', 'open', 'name', 'type', 'placeholder', 'href', 'src', 'alt', 'min', 'max', 'step', 'pattern', 'role', 'download', 'target', 'rel', 'width', 'height', 'loading', 'draggable', 'inert', 'autocomplete', 'accept', 'action', 'method'])

class ClassList {
  constructor(private el: SNode) {}
  private get list() {
    return (this.el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)
  }
  private set(l: string[]) {
    l.length ? this.el.setAttribute('class', l.join(' ')) : this.el.removeAttribute('class')
  }
  contains(c: string) {
    return this.list.includes(c)
  }
  add(...cs: string[]) {
    const l = this.list
    for (const c of cs) l.includes(c) || l.push(c)
    this.set(l)
  }
  remove(...cs: string[]) {
    this.set(this.list.filter((c) => !cs.includes(c)))
  }
  toggle(c: string, force?: boolean) {
    const on = force ?? !this.contains(c)
    on ? this.add(c) : this.remove(c)
    return on
  }
}

/** `el.style`: kept (compiled code writes it), never serialized (D132: no inline styles) */
class Style {
  [k: string]: unknown
  _m = new Map<string, string>()
  get cssText() {
    return [...this._m].map(([k, v]) => `${k}: ${v};`).join(' ')
  }
  set cssText(s: string) {
    this._m.clear()
    for (const d of String(s ?? '').split(';')) {
      const i = d.indexOf(':')
      if (i > 0) this._m.set(d.slice(0, i).trim(), d.slice(i + 1).trim())
    }
  }
  setProperty(k: string, v: string | null) {
    v == null || v === '' ? this._m.delete(k) : this._m.set(k, String(v))
  }
  removeProperty(k: string) {
    this._m.delete(k)
  }
  getPropertyValue(k: string) {
    return this._m.get(k) ?? ''
  }
}

export class SNode {
  [k: string]: any
  nodeType: number
  parentNode: SNode | null = null
  firstChild: SNode | null = null
  lastChild: SNode | null = null
  nextSibling: SNode | null = null
  previousSibling: SNode | null = null
  /** element: lowercase tag (case kept inside svg) */
  localName = ''
  /** text and comments */
  data = ''
  /** comment: the protocol tag it is written with ('[', ']', '|'; '' for a template marker) */
  _k?: string
  /** a text node created by the runtime (`text()`): written after a `,` marker */
  _rt?: boolean
  _a?: Map<string, string>
  _svg?: boolean
  private _st?: Style
  private _cl?: ClassList
  constructor(type: number, name = '') {
    this.nodeType = type
    this.localName = name
  }
  get tagName() {
    return this._svg ? this.localName : this.localName.toUpperCase()
  }
  get nodeName() {
    return this.nodeType === ELEMENT ? this.tagName : this.nodeType === TEXT ? '#text' : this.nodeType === COMMENT ? '#comment' : '#document-fragment'
  }
  get childNodes(): SNode[] {
    const out = []
    for (let n = this.firstChild; n; n = n.nextSibling) out.push(n)
    return out
  }
  get children(): SNode[] {
    return this.childNodes.filter((n) => n.nodeType === ELEMENT)
  }
  get isConnected() {
    let n: SNode | null = this
    while (n.parentNode) n = n.parentNode
    return !!n._doc
  }
  get style(): Style {
    return (this._st ??= new Style())
  }
  get classList(): ClassList {
    return (this._cl ??= new ClassList(this))
  }
  get className() {
    return this.getAttribute('class') ?? ''
  }
  set className(v: string) {
    this.setAttribute('class', v)
  }
  get id() {
    return this.getAttribute('id') ?? ''
  }
  set id(v: string) {
    this.setAttribute('id', v)
  }
  get textContent(): string {
    if (this.nodeType === TEXT || this.nodeType === COMMENT) return this.data
    let s = ''
    for (let n = this.firstChild; n; n = n.nextSibling) if (n.nodeType !== COMMENT) s += n.textContent
    return s
  }
  set textContent(v: string) {
    if (this.nodeType === TEXT || this.nodeType === COMMENT) {
      this.data = String(v)
      return
    }
    while (this.firstChild) this.removeChild(this.firstChild)
    if (v != null && v !== '') this.appendChild(text(String(v)))
  }
  set innerHTML(v: string) {
    while (this.firstChild) this.removeChild(this.firstChild)
    this.appendChild(parse(String(v ?? ''), this._svg))
  }
  get innerHTML(): string {
    let s = ''
    for (let n = this.firstChild; n; n = n.nextSibling) s += serialize(n)
    return s
  }
  get outerHTML() {
    return serialize(this)
  }
  getAttribute(k: string): string | null {
    return this._a?.get(k) ?? null
  }
  hasAttribute(k: string) {
    return !!this._a?.has(k)
  }
  setAttribute(k: string, v: string) {
    ;(this._a ??= new Map()).set(k, String(v))
  }
  removeAttribute(k: string) {
    this._a?.delete(k)
  }
  getAttributeNames() {
    return [...(this._a?.keys() ?? [])]
  }
  /** insert `n` (a fragment: its children) before `ref` (null: at the end) */
  insertBefore(n: SNode, ref: SNode | null): SNode {
    if (n.nodeType === FRAGMENT) {
      for (const c of n.childNodes) this.insertBefore(c, ref)
      return n
    }
    if (n === ref) return n
    n.parentNode?.removeChild(n)
    const prev = ref ? ref.previousSibling : this.lastChild
    n.parentNode = this
    n.previousSibling = prev
    n.nextSibling = ref
    prev ? (prev.nextSibling = n) : (this.firstChild = n)
    ref ? (ref.previousSibling = n) : (this.lastChild = n)
    return n
  }
  appendChild(n: SNode) {
    return this.insertBefore(n, null)
  }
  append(...ns: (SNode | string)[]) {
    for (const n of ns) this.appendChild(typeof n === 'string' ? text(n) : n)
  }
  removeChild(n: SNode) {
    n.previousSibling ? (n.previousSibling.nextSibling = n.nextSibling) : (this.firstChild = n.nextSibling)
    n.nextSibling ? (n.nextSibling.previousSibling = n.previousSibling) : (this.lastChild = n.previousSibling)
    n.parentNode = n.previousSibling = n.nextSibling = null
    return n
  }
  remove() {
    this.parentNode?.removeChild(this)
  }
  replaceChildren(...ns: SNode[]) {
    while (this.firstChild) this.removeChild(this.firstChild)
    this.append(...ns)
  }
  cloneNode(deep?: boolean): SNode {
    const c = new SNode(this.nodeType, this.localName)
    c.data = this.data
    c._svg = this._svg
    if (this._a) c._a = new Map(this._a)
    if (deep) for (let n = this.firstChild; n; n = n.nextSibling) c.appendChild(n.cloneNode(true))
    return c
  }
  /** delegated-event and listener handlers: what makes an element interactive */
  get interactive(): boolean {
    if (this._l) return true
    for (const k in this) if (k.startsWith('$$') && this[k]) return true
    return false
  }
  addEventListener(name: string) {
    ;(this._l ??= []).push(name)
  }
  removeEventListener() {}
  dispatchEvent() {
    return true
  }
  // the few element methods user code may call during setup on the server
  focus() {}
  blur() {}
  closest(sel: string): SNode | null {
    for (let n: SNode | null = this; n; n = n.parentNode) if (n.nodeType === ELEMENT && matches(n, sel)) return n
    return null
  }
  matches(sel: string) {
    return matches(this, sel)
  }
  querySelectorAll(sel: string): SNode[] {
    const out: SNode[] = []
    const walk = (n: SNode) => {
      for (let c = n.firstChild; c; c = c.nextSibling) if (c.nodeType === ELEMENT) matches(c, sel) && out.push(c), walk(c)
    }
    walk(this)
    return out
  }
  querySelector(sel: string): SNode | null {
    return this.querySelectorAll(sel)[0] ?? null
  }
}

export const text = (v: string) => Object.assign(new SNode(TEXT), { data: v })
export const comment = (v = '') => Object.assign(new SNode(COMMENT), { data: v })

/** write a property the way the browser would show it in markup (only what is visible as an attribute) */
export function setProp(el: SNode, k: string, v: unknown) {
  if (el.nodeType !== ELEMENT) return void (el[k] = v)
  if (k === 'textContent' || k === 'innerText') return void (el.textContent = v == null ? '' : String(v))
  if (k === 'innerHTML') return void (el.innerHTML = String(v ?? ''))
  if (k === 'value' || k === 'defaultValue') {
    if (el.localName === 'textarea') el.textContent = v == null ? '' : String(v)
    else if (el.localName === 'select') for (const o of el.querySelectorAll('option')) (o.getAttribute('value') ?? o.textContent) === String(v) ? o.setAttribute('selected', '') : o.removeAttribute('selected')
    else v == null ? el.removeAttribute('value') : el.setAttribute('value', String(v))
    return void (el._value = v)
  }
  const a = ATTR[k] ?? (SAME.has(k) ? k : null)
  if (a) {
    if (typeof v === 'boolean' && a !== 'spellcheck' && a !== 'draggable' && a !== 'contenteditable') v ? el.setAttribute(a, '') : el.removeAttribute(a)
    else v == null ? el.removeAttribute(a) : el.setAttribute(a, String(v))
  }
  el[k] = v
}

// ---------------------------------------------------------------- parse

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', copy: '©', reg: '®', hellip: '…', mdash: '—', ndash: '–', middot: '·', times: '×', rarr: '→', larr: '←', laquo: '«', raquo: '»', bull: '•', euro: '€' }
const decode = (s: string) =>
  s.indexOf('&') < 0
    ? s
    : s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (m, e: string) =>
        e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : (ENT[e] ?? m),
      )

/** Parse markup into a fragment, as the browser's `<template>` would (for well-formed compiler output). */
export function parse(html: string, svg = false): SNode {
  const root = new SNode(FRAGMENT)
  let cur = root
  let i = 0
  const n = html.length
  const open = (el: SNode) => {
    // (the browser's table rules that compiler output can meet: a row in a table gets a tbody)
    if (el.localName === 'tr' && cur.localName === 'table') {
      const tb = new SNode(ELEMENT, 'tbody')
      cur.appendChild(tb)
      cur = tb
    }
    cur.appendChild(el)
  }
  while (i < n) {
    if (html[i] === '<') {
      if (html.startsWith('<!--', i)) {
        const end = html.indexOf('-->', i + 4)
        const stop = end < 0 ? n : end
        cur.appendChild(comment(html.slice(i + 4, stop)))
        i = stop + 3
        continue
      }
      if (html[i + 1] === '!' || html[i + 1] === '?') {
        // `<!>` (the compiler's marker) and other bogus comments; a doctype is skipped
        const end = html.indexOf('>', i)
        const body = html.slice(i + 2, end < 0 ? n : end)
        if (!/^doctype/i.test(body)) cur.appendChild(comment(body.replace(/^-*|-*$/g, '')))
        i = (end < 0 ? n : end) + 1
        continue
      }
      if (html[i + 1] === '/') {
        const end = html.indexOf('>', i)
        const name = html.slice(i + 2, end).trim()
        const lname = cur._svg ? name : name.toLowerCase()
        // close up to the matching element (implicitly closing what is still open)
        for (let p: SNode | null = cur; p && p !== root; p = p.parentNode) {
          if (p.localName === lname) {
            cur = p.parentNode!
            break
          }
        }
        if (cur.localName === 'tbody' && lname === 'table') cur = cur.parentNode!.parentNode ?? root
        i = end + 1
        continue
      }
      const m = /^<([a-zA-Z][\w:-]*)/.exec(html.slice(i, i + 64))
      if (m) {
        const inSvg = svg || cur._svg || m[1].toLowerCase() === 'svg'
        const name = inSvg ? m[1] : m[1].toLowerCase()
        const el = new SNode(ELEMENT, name)
        if (inSvg) el._svg = true
        i += m[0].length
        // attributes
        for (;;) {
          while (i < n && /\s/.test(html[i])) i++
          if (html[i] === '>' || html.startsWith('/>', i) || i >= n) break
          const a = /^[^\s=>/]+/.exec(html.slice(i))
          if (!a) {
            i++
            continue
          }
          i += a[0].length
          let v = ''
          while (i < n && /\s/.test(html[i])) i++
          if (html[i] === '=') {
            i++
            while (i < n && /\s/.test(html[i])) i++
            const q = html[i]
            if (q === '"' || q === "'") {
              const end = html.indexOf(q, i + 1)
              v = html.slice(i + 1, end)
              i = end + 1
            } else {
              const u = /^[^\s>]+/.exec(html.slice(i))![0]
              v = u
              i += u.length
            }
          }
          el.hasAttribute(a[0]) || el.setAttribute(inSvg ? a[0] : a[0].toLowerCase(), decode(v))
        }
        const selfClose = html.startsWith('/>', i)
        i += selfClose ? 2 : 1
        open(el)
        if (VOID.has(name) || (selfClose && inSvg)) continue
        if (RAW.has(name) || RCDATA.has(name)) {
          const end = html.toLowerCase().indexOf(`</${name}`, i)
          const body = html.slice(i, end < 0 ? n : end)
          if (body) el.appendChild(text(RAW.has(name) ? body : decode(body)))
          i = end < 0 ? n : html.indexOf('>', end) + 1
          continue
        }
        cur = el
        continue
      }
    }
    const next = html.indexOf('<', i + 1)
    const stop = next < 0 ? n : next
    const t = decode(html.slice(i, stop))
    if (cur.lastChild?.nodeType === TEXT) cur.lastChild.data += t
    else cur.appendChild(text(t))
    i = stop
  }
  return root
}

// ---------------------------------------------------------------- serialize

const escText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/ /g, '&nbsp;')
const escAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;')

/** Hook for elements the serializer renders itself (custom elements with a shadow root). */
export type ElementHook = (el: SNode) => string | undefined
let hook: ElementHook | undefined
export const setElementHook = (h: ElementHook | undefined) => (hook = h)

/** attributes as markup, `style` left out (D132: styles go through the CSSOM on resume) */
export const attrs = (el: SNode) => {
  let s = ''
  if (el._a) for (const [k, v] of el._a) if (k !== 'style') s += v === '' ? ` ${k}` : ` ${k}="${escAttr(v)}"`
  return s
}

/** The markup of a node: the protocol's comment tags, a `,` before each runtime text (DESIGN.md §1). */
export function serialize(node: SNode, raw = false): string {
  // a deferred or static component's range (DESIGN.md §1)
  if (node._qs || node._qe) {
    const q = node._qs
    const end = node._qe
    node._qs = node._qe = undefined
    const s = (q ? `<!--q:${q.join(':')}-->` : '') + serialize(node, raw) + (end ? '<!--/q-->' : '')
    node._qs = q
    node._qe = end
    return s
  }
  // (markup put in as it is: a federation remote's fragment)
  if (node._html != null) return node._html
  switch (node.nodeType) {
    case TEXT:
      return raw ? node.data : (node._rt ? '<!--,-->' : '') + escText(node.data)
    case COMMENT:
      return `<!--${node._k ?? node.data}-->`
    case FRAGMENT: {
      let s = ''
      for (let c = node.firstChild; c; c = c.nextSibling) s += serialize(c, raw)
      return s
    }
  }
  const tag = node.localName
  let s = `<${tag}${attrs(node)}>`
  const inner = hook?.(node)
  if (inner !== undefined) s += inner
  if (VOID.has(tag) && !node._svg) return s
  const r = RAW.has(tag) || RCDATA.has(tag)
  for (let c = node.firstChild; c; c = c.nextSibling) s += r ? (RAW.has(tag) ? c.data : escText(c.textContent)) : serialize(c)
  return s + `</${tag}>`
}

/** a minimal selector match: compounds of tag, #id, .class and [attr] / [attr=value], comma lists */
export function matches(el: SNode, sel: string): boolean {
  return sel.split(',').some((part) => {
    const s = part.trim()
    const re = /([#.]?)([\w-]+)|\[([\w-]+)(?:=["']?([^"'\]]*)["']?)?\]/g
    let m: RegExpExecArray | null
    let any = false
    while ((m = re.exec(s))) {
      any = true
      if (m[3]) {
        const v = el.getAttribute(m[3])
        if (v === null || (m[4] !== undefined && v !== m[4])) return false
      } else if (m[1] === '#') {
        if (el.getAttribute('id') !== m[2]) return false
      } else if (m[1] === '.') {
        if (!el.classList.contains(m[2])) return false
      } else if (el.localName !== m[2].toLowerCase()) return false
    }
    return any
  })
}
