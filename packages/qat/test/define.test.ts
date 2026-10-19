// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { dynamic, on, onCleanup, onMount, template, text } from '../src'
import { define } from '../src/element'

afterEach(() => {
  document.body.innerHTML = ''
})
const card = template('<div class="card"><b> </b><button></button></div>')

function UserCard(props: { name: string; userId: string; onSelect: (d: unknown) => void; children?: Node[] }) {
  const el = card() as Element
  text(el.firstChild!.firstChild!, () => props.name)
  on(el.lastChild as Element, 'click', () => props.onSelect({ id: props.userId }))
  if (props.children) el.append(...props.children)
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
  it('dispatches CustomEvents for onX props', () => {
    const t = tag()
    define(t, UserCard, { props: ['name', 'userId'] })
    document.body.innerHTML = `<div><${t} user-id="42"></${t}></div>`
    const fn = vi.fn()
    document.body.firstElementChild!.addEventListener('select', (e) => fn((e as CustomEvent).detail))
    ;(document.querySelector(`${t} button`) as HTMLElement).click()
    expect(fn).toHaveBeenCalledWith({ id: '42' })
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
