import { component, signal, template } from '@qatjs/core'
import { mergeProps } from '@qatjs/core/props'
const _tpl$1 = /*#__PURE__*/ template('<p>Body</p>')
const _tpl$2 = /*#__PURE__*/ template('<h2>Header</h2>')
import Card from './card.qx'
export default function Page() {
  const open = signal(false)
  let card
  const extra = { id: 'main' }
  return (
    component(Card, mergeProps(extra, { title: 'Hello', get open() { return open() }, 'on:update:open': (_v$1) => open.set(_v$1), 'on:close': () => (open.set(false)), ref: (_v$2) => card = _v$2, children: () => _tpl$1(), slots: { header: () => _tpl$2() } }))
  )
}