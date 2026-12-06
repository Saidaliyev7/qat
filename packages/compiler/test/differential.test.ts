// @vitest-environment happy-dom
// The compiler against JavaScript itself: each body runs twice — as it is written, with `state`,
// `shallow` and `derived` the identity (a `let` is a `let`), and compiled, in a component — and
// what the two record must be the same, value for value, error for error. A table of shapes and,
// for the operators, of the values that tell `++` from `+ 1`: 0.1, 2 ** 53, a BigInt, a string.
//
// What is not here, because it is meant to differ: a deep state's value is its proxy (`(o = src)
// !== src`), a derived is recomputed (the plain run takes it once), destructuring assignment to a
// state is refused (QX-MACRO-ARGS).
import * as nodeModule from 'node:module'
import { afterEach, describe, expect, it } from 'vitest'
import { load, mount, qx } from './harness'

const g = globalThis as any
afterEach(() => (document.body.innerHTML = ''))

/** a recorded value, comparable: 1n is not 1, -0 is not 0, NaN is NaN, '5' is not 5 */
const ser = (v: any): any =>
  typeof v === 'bigint' ? `${v}n` : typeof v === 'function' ? 'fn' : typeof v === 'number' ? (Number.isNaN(v) ? 'NaN' : Object.is(v, -0) ? '-0' : v) : typeof v === 'string' ? `'${v}'` : v === undefined ? 'undefined' : Array.isArray(v) ? v.map(ser) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, ser(x)])) : v

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
const id = (v: any) => v

/** the body as JavaScript runs it */
async function plain(pre: string, body: string) {
  const seen: any[] = []
  let thrown = ''
  try {
    await new AsyncFunction('S', 'id', 'state', 'shallow', 'derived', `'use strict'\n${pre}\n${body}`)((...v: any[]) => seen.push(...v.map(ser)), id, id, id, id)
  } catch (e: any) {
    thrown = String(e?.name)
  }
  return { seen, thrown }
}

/** the body compiled: in a component's function, run once it is mounted */
async function compiled(pre: string, body: string) {
  const src = `const id = (v) => v\nexport default function A() {\n${pre}\nglobalThis.__run = async () => {\n${body}\n}\nreturn <p>ok</p>\n}`
  const c = qx(src)
  if (c.errors.length) return { seen: [], thrown: 'compile: ' + c.errors.map((e) => e.code + ' ' + e.message).join(' | '), code: '' }
  const seen: any[] = []
  g.S = (...v: any[]) => seen.push(...v.map(ser))
  let thrown = ''
  const m = await mount((await load(src)).default)
  try {
    await g.__run()
  } catch (e: any) {
    thrown = String(e?.name)
  }
  m.dispose()
  return { seen, thrown, code: c.code }
}

/** `js`: the body without its types, where it has any */
type Row = [name: string, pre: string, body: string, js?: { pre?: string; body?: string }]

/** Node's own TypeScript stripper, the compiler's safety net (Node ≥ 22.13; not on 22.12, D117) */
const stripper = typeof (nodeModule as { stripTypeScriptTypes?: unknown }).stripTypeScriptTypes === 'function'
/** the rows whose TypeScript the compiler leaves to it (a class's `private readonly`, its type parameters): QX-TS-UNSUPPORTED without */
const STRIPPED = new Set(['typed fields'])

function table(rows: Row[]) {
  for (const [name, pre, body, js] of rows)
    (STRIPPED.has(name) && !stripper ? it.skip : it)(name, async () => {
      const want = await plain(js?.pre ?? pre, js?.body ?? body)
      const got = await compiled(pre, body)
      expect({ seen: got.seen, thrown: got.thrown }, got.code).toEqual(want)
    })
}

// ------------------------------------------------------------------ ++ and --, by value
/** every place an update stands: its value taken (postfix, prefix), not taken (a statement, a `for`'s head, a comma, a handler's arrow) */
const UPDATES = (x: string, set: (v?: string) => string) =>
  [
    `S(${x}++, ${x})`,
    `S(${x}--, ${x})`,
    `S(++${x}, ${x})`,
    `S(--${x}, ${x})`,
    `${x}++; S(${x})`,
    `${x}--; S(${x})`,
    `++${x}; S(${x}); --${x}; S(${x})`,
    `for (let i = 0; i < 2; i++, ${x}++) {} S(${x})`,
    `S((${x}++, ${x}--, ${x}))`,
    `const up = () => ${x}++; const down = () => --${x}; S(up(), ${x}, down(), ${x})`,
    `const arr = [10, 20, 30]; ${set('0')}; S(arr[${x}++], arr[${x}++], arr[--${x}], ${x})`,
    `${set()}; S(${x}++ + ${x}++, ${x}); ${set()}; S(${x} = ${x}++ + ++${x})`,
  ]
    .map((shape) => `try { ${set()}; ${shape} } catch (e) { S(e.name) }`)
    .join('\n')

/** numbers a literal writes: the compiler may know the state only ever holds one (`x.set(x() + 1)`) — and must still be right */
const NUMBERS = ['0', '1', '0.1', '-0.1', '2 ** 53', '-(2 ** 53)', '2 ** 53 - 1', '1e21', '-1', '0.30000000000000004']
/** any other value: JavaScript's own `++` */
const OTHERS = ['1n', '2n ** 64n', `'5'`, `'0.1'`, `'a'`, `''`, 'true', 'null', 'undefined', 'NaN', 'Infinity', '{ valueOf: () => 4 }', '[7]', 'new Date(5)']

describe('differential: ++ and -- on a state, by the value it holds', () => {
  table([
    ...NUMBERS.map((v): Row => [`a number the compiler sees: ${v}`, `let x = state(${v})`, UPDATES('x', (to = v) => `x = ${to}`)]),
    ...NUMBERS.map((v): Row => [`a number it does not see: ${v}`, `let x = state(id(${v}))`, UPDATES('x', (to = v) => `x = id(${to})`)]),
    ...OTHERS.map((v): Row => [`${v}`, `let x = shallow(${v})`, UPDATES('x', (to = v) => `x = ${to}`)]),
    ['a number at first, a string later (an input writes strings)', `let x = state(0)`, `x = id('5'); S(x++, x); x = id('5'); x++; S(x); x = id(1n); S(++x, x--, x)`],
    ['a number at first, `+=` of what is not one', `let x = state(1)`, `x += id('2'); S(x++, x); x++; S(x)`],
    ['typed `number`', `let x = state<number>(id(0.1))`, `S(x++, x, --x); x++; S(x)`, { pre: `let x = state(id(0.1))` }],
    // (the arrows the compiler writes take `v` and `o`: a state of that name is not theirs)
    ['a state named v', `let v = state(id(0.1)); let o = state(0.1)`, `S(v++, v, o++, o, --v, --o); v++; o--; S(v, o)`],
    ['a state named o, and a, b', `let o = shallow('5'); let a = shallow(1n); let b = state(2 ** 53)`, `S(o++, o, a++, a, b++, b, b--, b)`],
  ])
})

// ------------------------------------------------------------------ shapes
describe('differential: new', () => {
  table([
    ['new on a member of a state', `let lib = shallow({ Foo: class { v = 1 }, deep: { Bar: class { w = 2 } } })`, `S(new lib.Foo().v, new lib.deep.Bar().w, new lib['Foo']().v, new lib.Foo instanceof lib.Foo, new (lib.Foo)().v)`],
    ['new on a member of a deep state', `let lib = state({ Foo: class { v = 1 } })`, `S(new lib.Foo().v)`],
    ['new on a state itself', `let K = shallow(Date)`, `S(new K(0).getTime(), new K(5) instanceof Date, typeof new K, new K(7).getTime())`],
    ['new on a derived', `let n = state(1); let K = derived(Map); let lib = derived({ Foo: class { v = 3 } })`, `S(new K([[1, 2]]).get(1), new lib.Foo().v)`],
    ['new with a state among its arguments, and a call beside it', `let n = state(3); let mk = shallow(() => Date)`, `S(new Array(n).length, new (mk())(n).getTime(), new (class { constructor(a) { this.a = a } })(n).a)`],
    ['new through a type assertion', `let lib = shallow({ Foo: class { v = 1 } })`, `S(new lib!.Foo().v, new (lib as any).Foo().v)`, { body: `S(new lib.Foo().v, new (lib).Foo().v)` }],
  ])
})

describe('differential: class fields and class scopes', () => {
  table([
    ['a field is a state: instance, static, private, computed', `let x = state(1); let k = state('m')`, `x = 2; class C { y = x; static s = x; #p = x; z = x + 1; f = () => x; g = [x]; [k] = x; static [k + '2'] = x; p() { return this.#p } } const c = new C(); x = 3; S(c.y, C.s, c.p(), c.z, c.f(), c.g, c.m, C.m2)`],
    ['a field named as the state', `let x = state(1)`, `x = 2; class C { x = x; static x = 9; m() { return x } } const c = new C(); S(c.x, C.x, c.m())`],
    ['a field writes a state', `let x = state(1)`, `class C { y = (x = 5); z = x++; static { x++ } } const c = new C(); S(c.y, c.z, x)`],
    ['typed fields', `let x = state<number>(1)`, `x = 2; class C<T> { private readonly a: number = x; static s: number = x; m<U>(v: U): number { return x } } S(new C<string>().a, C.s, new C().m<number>(1))`, { pre: `let x = state(1)`, body: `x = 2; class C { a = x; static s = x; m(v) { return x } } S(new C().a, C.s, new C().m(1))` }],
    ['extends a state; a state as a computed method name', `let Base = shallow(class { b = 1 }); let k = state('m')`, `class D extends Base { [k]() { return 2 } } S(new D().b, new D().m())`],
    ["a class expression's own name, in its fields and methods", `let x = state(1)`, `x = 2; const K = class x { static n = typeof x; static make() { return new x() } v = 3; w = x.n; static f = () => x.name }; S(K.n, K.make().v, K.make().w, K.f(), (class x { static n = typeof x }).n, x)`],
    ["a class declaration's name in a block", `let x = state(1)`, `x = 2; { class x { static v = 4 } S(x.v) } S(x)`],
    ['members shadow: constructor, method, setter, static default', `let x = state(1)`, `x = 2; class C { constructor(x) { this.v = x } m(x) { return x } set q(x) { this.w = x } static n(x = 9) { return x } } const c = new C('c'); c.q = 'q'; S(c.v, c.m('m'), c.w, C.n(), x)`],
  ])
})

describe('differential: scopes, shadowing and closures', () => {
  table([
    ['a default parameter does not see what the body declares', `let x = state(1)`, `function f(p = x) { let x = 99; return [p, x] } const g = (p = () => x) => { const x = 'in'; return [p(), x] }; function h(p = x) { var x; return [p, x] } x = 2; S(f(), g(), h(), f(7))`],
    ['default parameters: the state, an earlier parameter, a closure', `let x = state(1)`, `function f(p = x, q = p + x) { return [p, q] } const g = (a = () => x, b = a() + 1) => { x = 10; return [a(), b] }; x = 2; S(f(), f(10), g())`],
    ['a parameter shadows, a default beside it reads it', `let x = state(1)`, `function f(x = 5, y = x) { x++; return [x, y] } const g = ({ x, y = x }, [z = x] = []) => [x, y, z]; x = 2; S(f(), f(7), g({ x: 'p' }), x)`],
    ['a named function expression: its name in a default', `let x = state(1)`, `x = 2; const f = function x(n, again = x) { return n ? n * again(n - 1) : 1 }; S(f(4), x)`],
    ['inner let, catch, loop variables', `let x = state(1)`, `x = 2; { let x = 'in'; x += '!'; S(x) } try { throw 'e' } catch (x) { x += '!'; S(x) } try { throw { x: 'd' } } catch ({ x }) { S(x) } for (let x = 0; x < 2; x++) S(x); for (const x of ['a']) S(x); for (const x in { k: 1 }) S(x); S(x)`],
    ['var hoisting, a function in a block, a switch', `let x = state(1)`, `x = 2; const f = () => { const t = typeof x; x = 7; var x; return [t, x] }; { function x() { return 'fn' } S(x()) } switch (1) { case 1: { let x = 'in'; S(x) } } switch (x) { case 2: let y = x; S(y) } S(f(), x)`],
    ['a label, keys and methods of the name', `let x = state(1)`, `x = 2; x: for (;;) { if (x) break x } const o = { x: 5, m: { x() { return 6 } }, get g() { return x }, set g(n) { x = n } }; o.g = 4; o.g += 2; o.g++; S(o.x, o.m.x(), o.g, { x }, { ['k' + x]: x }, x)`],
    ['closures see later writes; a loop makes one binding each turn', `let x = state(1)`, `const get = () => x; const fns = []; for (let i = 0; i < 3; i++) fns.push(() => i + x); const late = new Promise((r) => setTimeout(() => r(x), 1)); x = 10; S(get(), fns.map((f) => f()), await late); const all = []; for (x = 0; x < 3; x++) all.push(() => x); S(all.map((f) => f()))`],
    ['callback parameters of the name', `let x = state([3, 4])`, `S(x.map((x) => x * 2), x.reduce((x, y) => x + y, 0), x.filter(function (v) { return v > x.length + 1 }))`],
    ['a computed key in a destructuring pattern is read', `let x = state('k')`, `const { [x]: v = 'none', a = x } = { k: 'found' }; const f = ({ [x]: w }, [p = x] = []) => [w, p]; x = 'q'; S(v, a, f({ q: 1 }))`],
    ['typed shadows', `let x = state<number>(3)`, `x = 4; const f = (x: string, y: number = 1): string => x + y; const h = ({ x }: { x: string }) => x; { let x: string | undefined; x = 'in'; S(x) } S(f('a'), h({ x: 'b' }), x)`, { pre: `let x = state(3)`, body: `x = 4; const f = (x, y = 1) => x + y; const h = ({ x }) => x; { let x; x = 'in'; S(x) } S(f('a'), h({ x: 'b' }), x)` }],
  ])
})

describe('differential: assignments', () => {
  table([
    ['compound operators', `let x = state(7)`, `x %= 4; S(x); x <<= 3; S(x); x >>>= 1; S(x); x |= 1; S(x); x ^= 3; S(x); x &= 6; S(x); x /= 4; S(x); x -= -1; S(x); x **= 2; S(x, (x **= 0.5), x)`],
    ['compound with a BigInt and a string', `let n = shallow(2n); let s = shallow('a')`, `n **= 3n; n += 1n; S(n, (n -= 2n)); s += 1; s += null; s += [2]; S(s); try { n += 1 } catch (e) { S(e.name) } S(n)`],
    ['the right side: a condition, a comma, the state itself', `let x = state(7)`, `let c = true; x *= c ? 2 : 3; S(x); x -= 1, 2; S(x); x += x = 10; S(x); x += x++; S(x); x = x++ + x; S(x); x = (x, x = 3, x + 1); S(x)`],
    ['logical: what runs, what is given back', `let x = state(1); let z = state(0); let n = state(null)`, `let calls = 0; const f = () => (calls++, 'f'); S(x ||= f(), calls, z ||= f(), calls, z &&= 'k', n ??= f(), calls, n ??= f(), calls, x &&= 0, x &&= f(), calls, x, z, n)`],
    ['logical: in a condition, an arrow, beside a plain variable', `let x = state(0)`, `let y = 0; const c = true; S(c ? x ||= 1 : 2); y = x ||= 3; S(y); const g = () => x &&= 4; S(g(), x); y ||= x ??= 9; S(y)`],
    ['through a type assertion', `let x = state<number | null>(3)`, `x!++; S(x); x! += 1; S(x); (x as number) = 7; S(x); S(x!--, (x as number) *= 2, ++x!, x)`, { pre: `let x = state(3)`, body: `x++; S(x); x += 1; S(x); (x) = 7; S(x); S(x--, x *= 2, ++x, x)` }],
    ['in a condition, a loop, a switch', `let x = state(0)`, `let n = 0; while ((x += 2) < 7) n++; do { n++ } while (x-- > 5); if ((x = 0)) n = -1; const log = []; x = 1; switch (x) { case 1: x = 2; case 2: log.push(x); x++; break; case 3: log.push('no') } S(n, log, x)`],
    ['odd values written', `let x = shallow(0)`, `x = -0; S(x); x = NaN; S(x); x = undefined; S(x, x ?? 'd'); x++; S(x)`],
    ['async: after an await, around one', `let x = state(1)`, `x = await Promise.resolve(5); S(x); x += await Promise.resolve(2); S(x); const p = (async () => { x += await new Promise((r) => setTimeout(() => r(100), 2)) })(); x = 50; await p; S(x); for await (const v of [Promise.resolve(1), 2]) x += v; const f = async (d = x) => { await null; return d + x++ }; S(await f(), x)`],
    ['a generator', `let x = state(1)`, `function* gen() { x = yield x; yield x++; yield x; x += yield* [5]; return x } const it = gen(); S(it.next().value, it.next(10).value, it.next().value, it.next().value, it.next().value, x)`],
    ['try and finally', `let x = state(1)`, `const f = () => { try { return x } finally { x = 9 } }; S(f(), x); try { throw 5 } catch (e) { x = e } finally { x++ } S(x)`],
  ])
})

describe('differential: evaluation order', () => {
  table([
    ['an index that counts, a member that is written', `let arr = state([{ count: 1 }, { count: 5 }]); let i = state(0)`, `arr[i++].count += 1; S(i, arr[0].count, arr[1].count); const log = []; const k = (n) => (log.push(n), n); arr[k(1)].count += k(10); arr[k(0)][(log.push('p'), 'count')] ||= k(3); S(log, arr[1].count, arr[0].count)`],
    ['an index that counts, in a string and a BigInt', `let a = state([10, 20, 30]); let i = shallow('0'); let j = shallow(0n)`, `S(a[i++], a[i++], a[++i - 1], i, a[j++], j); a[i = 0] = a[i + 1]; S([...a])`],
    ["a member's logical assignment runs its right side once, or not", `let st = state({ x: 0, y: 1 })`, `let calls = 0; const f = () => ++calls; st.x ||= f(); st.y ||= f(); st.z ??= f(); st.z ??= f(); S(st.x, st.y, st.z, calls, st.x++, ++st.x, st.x)`],
    ['the left is read before the right runs', `let x = state(1)`, `const bump = () => (x = 100, 1); x += bump(); S(x); x = 1; S(x + bump() + x); x = 1; S(x++ + bump() + x)`],
    ['operands that write: each once, left to right', `let x = state(1); let y = state(2)`, `S((x = 5, y = x + 1), x, y); x = y = x + y; S(x, y); S(x++ + y++, x, y, x-- - --y); const log = []; const w = (n) => (log.push(n), n); x = w(1) + (y = w(2)) + w(y++) + w(++x); S(log, x, y)`],
  ])
})

describe('differential: reads', () => {
  table([
    ['optional chaining', `let o = state(null); let f = state(null)`, `S(o?.a, o?.a.b.c, o?.[0], f?.()); o = { a: { b: 1 } }; f = () => 7; S(o?.a?.b, o.a?.['b'], o?.z?.q, f?.(), f())`],
    ['a state that holds a function, a Map, an object with `set`', `let cb = shallow(() => 7); let m = shallow(new Map()); let o = shallow({ set: (v) => 'own-' + v, update: 3 })`, `m.set('k', 1); S(cb(), cb.call(null), m.get('k'), m.size, o.set(1), o.update)`],
    ['operators around a read', `let x = state(3); let a = state([1, 2]); let tag = shallow((s, ...v) => s.raw.join('|') + v.join())`, `S(typeof x, void x, 'length' in a, \`\${x}-\${a.length}\`, [...a, x], -x, !x, x ? 1 : 2, (x, 5), tag\`a\${x}b\`, x ** 2, (-x) ** 2, 2 ** x ** 2, typeof nope)`],
    ['object literals', `let x = state(1)`, `x = 2; const o = { a: x, b: [x], c: { d: x }, e: () => x, ...{ f: x }, x, ['g']: x, async h() { return x }, *i() { yield x } }; S(o.a, o.b, o.c.d, o.e(), o.f, o.x, o.g, await o.h(), [...o.i()])`],
    ['type erasure around a read', `let x = state<number | null>(3)`, `const pass = <T,>(v: T): T => v; function g<T>(this: void, v: T, w?: T): T { return v } S((x as number) + 1, (x satisfies number | null), x! + 1, x!.toFixed(1), pass<number>(x!), g<number>(x!), new Array<number>(x!).length)`, { pre: `let x = state(3)`, body: `const pass = (v) => v; function g(v, w) { return v } S(x + 1, x, x + 1, x.toFixed(1), pass(x), g(x), new Array(x).length)` }],
    ['names the compiler also uses', `const signal = (v) => 'mine' + v; const computed = 2; const deep = 3; const u = 4; const template = 5; const insert = 6; let x = state({ a: 1 })`, `x = { a: 5 }; x.a++; S(signal(1), computed, deep, u, template, insert, x.a)`],
  ])
})

// ------------------------------------------------------------------ where the markup reads
describe('differential: the same in the markup', () => {
  const rows: [string, string, string][] = [
    ['new on a member of a state', `export default function A() { let lib = shallow({ Foo: class { v = 'ok' } }); let K = derived(Map); return <p>{new lib.Foo().v}|{new K().size}</p> }`, 'ok|0'],
    ['new on a keyed item', `export default function A() { let list = state([{ id: 1, K: class { v = 'ok' } }]); return <p>{for (const it of list)}<i key={it.id}>{new it.K().v}</i>{/for}</p> }`, 'ok'],
    ['a class field in the setup', `export default function A() { let x = state('S'); class C { y = x; z = String(x) } const c = new C(); return <p>{typeof c.y}|{c.z}</p> }`, 'string|S'],
    ['a class field of a module', `let x = state('M'); x = 'N'; class C { y = x }\nexport default function A() { return <p>{typeof new C().y}|{new C().y}</p> }`, 'string|N'],
    ['a callback parameter, a block item shadow the state', `export default function A() { let x = state('S'); let list = state(['a', 'b']); return <p>{list.map((x) => <i>{x}</i>)}{for (const x of list)}<b>{x}</b>{/for}|{x}</p> }`, 'abab|S'],
  ]
  for (const [name, src, want] of rows)
    it(name, async () => {
      const c = qx(src)
      expect(c.errors.map((e) => e.code + ' ' + e.message)).toEqual([])
      const m = await mount((await load(src)).default)
      expect(m.text(), c.code).toBe(want)
    })
})
