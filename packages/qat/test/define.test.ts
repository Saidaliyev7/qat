// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  dynamic,
  insert,
  on,
  onCleanup,
  onMount,
  template,
} from '../src'
import { define } from '../src/element'

afterEach(() => {
  document.body.innerHTML = ''
})
const card = template('<div class="card"><b> </b><button></button></div>')

function UserCard(props: any) {
  // compiled form of: let emit = emits<{ select: { id: string } }>(); … emit('select', { id: userId })
  const emit = (type: string, args: unknown[], options?: object) => props['on:' + type]?.apply(options, args)
  const el = card() as Element
  insert(el.firstChild!, () => props.name)
  on(el.lastChild as Element, 'click', () => emit('select', [{ id: props.userId }]))
  if (props.children) el.append(...props.children())
  return el
}

let n = 0
const tag = () => `x-card-${++n}`

describe('define', () => {
  it('renders into light DOM and maps attributes to props', () => {
    const t = tag()
    define(t, UserCard, { props: ['name', 'userId'] })
    document.body.innerHTML = `<${t} name="Ada" user-id="7"></${t}>`
    const el = document.body.firstElementChild!
    expect(el.shadowRoot).toBeNull()
    expect(el.querySelector('b')!.textContent).toBe('Ada')
    el.setAttribute('name', 'Grace')
    expect(el.querySelector('b')!.textContent).toBe('Grace')
  })
  it('maps properties to props, including ones set before upgrade', () => {
    const t = tag()
    const el = document.createElement(t) as any
    el.name = 'early'
    define(t, UserCard, { props: ['name'] })
    document.body.append(el)
    expect(el.querySelector('b').textContent).toBe('early')
    el.name = 'late'
    expect(el.querySelector('b').textContent).toBe('late')
    expect(el.name).toBe('late')
  })
  it('emit dispatches a composed, non-bubbling CustomEvent (A2)', () => {
    const t = tag()
    define(t, UserCard, { props: ['name', 'userId'] })
    document.body.innerHTML = `<div><${t} user-id="42"></${t}></div>`
    const onEl = vi.fn()
    const onParent = vi.fn()
    const el = document.querySelector(t)!
    el.addEventListener('select', (e) => onEl((e as CustomEvent).detail, e.bubbles, e.composed))
    document.body.firstElementChild!.addEventListener('select', onParent)
    ;(document.querySelector(`${t} button`) as HTMLElement).click()
    expect(onEl).toHaveBeenCalledWith({ id: '42' }, false, true)
    expect(onParent).not.toHaveBeenCalled()
  })
  it('emit with { bubbles: true } bubbles; tuple payloads arrive as an array', () => {
    const t = tag()
    define(t, (props: any) => {
      const emit = (type: string, args: unknown[], options?: object) => props['on:' + type]?.apply(options, args)
      const b = template('<button></button>')() as Element
      on(b, 'click', () => {
        emit('pick', [{ n: 1 }], { bubbles: true })
        emit('pair', ['a', 2])
      })
      return b
    })
    document.body.innerHTML = `<div><${t}></${t}></div>`
    const seen: unknown[] = []
    document.body.firstElementChild!.addEventListener('pick', (e) => seen.push((e as CustomEvent).detail))
    document.querySelector(t)!.addEventListener('pair', (e) => seen.push((e as CustomEvent).detail))
    ;(document.querySelector(`${t} button`) as HTMLElement).click()
    expect(seen).toEqual([{ n: 1 }, ['a', 2]])
  })
  it('exposed members become element methods and getters (A7)', () => {
    const t = tag()
    define(t, (props: any) => {
      let n = 1
      props.ref?.({ bump: () => n++, get count() { return n } })
      return template('<p></p>')()
    })
    const el = document.createElement(t) as any
    document.body.append(el)
    expect(el.count).toBe(1)
    el.bump()
    expect(el.count).toBe(2)
  })
  it('projects slot="x" children into props.slots (A1)', () => {
    const t = tag()
    define(t, (props: any) => {
      const el = template('<section><header></header><main></main></section>')() as Element
      ;(el.firstChild as Element).append(...(props.slots.header?.() ?? []))
      ;(el.lastChild as Element).append(...(props.children?.() ?? []))
      return el
    })
    const el = document.createElement(t)
    el.innerHTML = '<h1 slot="header">Title</h1><p>body</p>'
    document.body.append(el)
    expect(el.querySelector('header')!.innerHTML).toBe('<h1>Title</h1>')
    expect(el.querySelector('main')!.innerHTML).toBe('<p>body</p>')
  })
  it('an element removed and put back later still has its children and slots', async () => {
    const t = tag()
    define(t, (props: any) => {
      const el = template('<section><header></header><main></main></section>')() as Element
      ;(el.firstChild as Element).append(...(props.slots.header?.() ?? []))
      ;(el.lastChild as Element).append(...(props.children?.() ?? []))
      return el
    })
    const el = document.createElement(t)
    el.innerHTML = '<h1 slot="header">Title</h1><p>body</p>'
    document.body.append(el)
    el.remove()
    await Promise.resolve()
    expect(el.innerHTML).toBe('')
    document.body.append(el)
    expect(el.querySelector('header')!.innerHTML).toBe('<h1>Title</h1>')
    expect(el.querySelector('main')!.innerHTML).toBe('<p>body</p>')
  })
  it('passes initial light-DOM children as props.children', () => {
    const t = tag()
    define(t, UserCard)
    const el = document.createElement(t)
    el.innerHTML = '<i>kid</i>'
    document.body.append(el)
    expect(document.querySelector(`${t} .card i`)!.textContent).toBe('kid')
  })
  it('opts into shadow DOM', () => {
    const t = tag()
    define(t, UserCard, { shadow: true, props: ['name'] })
    document.body.innerHTML = `<${t} name="S"></${t}>`
    const el = document.body.firstElementChild!
    expect(el.shadowRoot!.querySelector('b')!.textContent).toBe('S')
    expect(el.querySelector('b')).toBeNull()
  })
  it('reads Comp.props when no option is given', () => {
    const t = tag()
    const C = Object.assign((p: { label: string }) => dynamic(() => p.label), { props: ['label'] })
    define(t, C)
    document.body.innerHTML = `<${t} label="L"></${t}>`
    expect(document.body.textContent).toBe('L')
  })
  it('mounts on connect and unmounts after removal, surviving moves', async () => {
    const t = tag()
    const mount = vi.fn()
    const cleanup = vi.fn()
    define(t, () => {
      onMount(mount)
      onCleanup(cleanup)
      return template('<p></p>')()
    })
    const el = document.createElement(t)
    document.body.append(el)
    expect(mount).toHaveBeenCalledTimes(1)
    const other = document.createElement('div')
    document.body.append(other)
    other.append(el) // move: disconnect + connect
    await Promise.resolve()
    expect(cleanup).not.toHaveBeenCalled()
    el.remove()
    await Promise.resolve()
    expect(cleanup).toHaveBeenCalledTimes(1)
  })
})
