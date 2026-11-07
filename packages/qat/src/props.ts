// SPDX-License-Identifier: MIT
// `@qatjs/core/props`: prop utilities (imported by compiled spreads and `...rest` props; fix prompt A6).

type Props = Record<PropertyKey, any>
const keys = Reflect.ownKeys

/** a lazy props object: nothing is read until a key is accessed */
const view = (has: (k: PropertyKey) => boolean, get: (k: PropertyKey) => any, own: () => (string | symbol)[]): Props =>
  new Proxy({} as Props, {
    get: (_, k) => (has(k) ? get(k) : undefined),
    has: (_, k) => has(k),
    ownKeys: own,
    getOwnPropertyDescriptor: (_, k) => (has(k) ? { enumerable: true, configurable: true, get: () => get(k) } : undefined),
  })

/**
 * Merge props objects lazily: getters are forwarded unevaluated, later sources win, and reactivity
 * is kept (sources are read at access time). Compiled from `<C {...a} b={1} />`.
 * @example mergeProps(rest, { get title() { return t() } })
 */
export const mergeProps = (...sources: (Props | null | undefined)[]): Props => {
  const s = sources.filter(Boolean) as Props[]
  const at = (k: PropertyKey) => s.findLast((x) => k in x)
  return view((k) => !!at(k), (k) => at(k)![k], () => [...new Set(s.flatMap(keys))])
}

/**
 * Split props into `[picked, rest]` lazy views (no getter is evaluated). Compiled from a `...rest`
 * in a component's props pattern; also handy in wrapper components.
 * @example const [own, rest] = splitProps(props, ['class', 'style', 'ref'])
 */
export const splitProps = (props: Props, picked: PropertyKey[]): [Props, Props] =>
  [true, false].map((inside) => {
    const ok = (k: PropertyKey) => picked.includes(k) === inside && k in props
    return view(ok, (k) => props[k], () => keys(props).filter(ok))
  }) as [Props, Props]
