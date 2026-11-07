// SPDX-License-Identifier: MIT
/**
 * `define()` on the server (a server build resolves `@qatjs/core/element` here). A custom element defined
 * with `{ shadow: true }` is written with its component rendered into Declarative Shadow DOM
 * (`<template shadowrootmode="open">`), which the browser attaches while parsing and `@qatjs/resume`
 * claims when the element upgrades. Light-DOM elements are left as written: the browser renders
 * them on upgrade (their initial children are their slots).
 */
import { component } from '@qatjs/core'
import { context } from './context'
import { type SNode, setElementHook } from './dom'
import { appHTML, pass } from './render'

export interface DefineOptions {
  shadow?: boolean
  props?: string[]
}

const defined = new Map<string, [(props: any) => unknown, DefineOptions]>()
const kebab = (s: string) => s.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())

export function define(tag: string, Comp: ((props: any) => unknown) & { props?: string[] }, opts: DefineOptions = {}) {
  defined.set(tag, [Comp, opts])
  return class {}
}

setElementHook((el: SNode) => {
  const d = defined.get(el.localName)
  if (!d?.[1].shadow) return
  const [Comp, opts] = d
  const props: Record<string, unknown> = {}
  for (const n of opts.props || (Comp as any).props || []) props[n] = n in el && el[n] !== undefined ? el[n] : (el.getAttribute(kebab(n)) ?? undefined)
  const shadow = pass(context(new URL('http://localhost/')), () => component(Comp, props) as any)
  return `<template shadowrootmode="open">${appHTML(shadow)}</template>`
})
