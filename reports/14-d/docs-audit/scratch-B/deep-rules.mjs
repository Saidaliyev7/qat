// Runs reactivity.md's deep-state rules against the built runtime.
const Q = '../../../../packages/qat/dist/'
const { signal, computed, effect, batch, root } = await import(Q + 'index.js')
const { deep, raw } = await import(Q + 'deep.js')
const log = (k, v) => console.log(k.padEnd(52), v)

root(() => {
  // rule 4: array methods notify once at end of call
  const s = signal(deep([1, 2, 3]))
  let runs = 0
  effect(() => { s().length; s()[0]; runs++ })
  runs = 0
  s().splice(0, 2, 9, 9, 9)
  log('rule4 splice notifies once (runs)', runs)
  // rule 4b: calling push inside effect does not depend on array
  const t = signal(deep([]))
  let er = 0
  effect(() => { er++; if (er < 5) t().push(er) })
  er = 0
  t().push(100)
  log('rule4b push in effect -> effect not dependent (runs after outer push)', er)
  // rule 6: equal write notifies nothing
  const o = signal(deep({ a: 1 }))
  let r6 = 0
  effect(() => { o().a; r6++ })
  r6 = 0
  o().a = 1
  log('rule6 equal write runs', r6)
  // rule 2: proxy caching
  const p = signal(deep({ child: { x: 1 } }))
  log('rule2 same proxy', p().child === p().child, 'raw', raw(p().child) === raw(p().child))
  // frozen
  const f = deep(Object.freeze({ a: 1 }))
  log('frozen not proxied', raw(f) === f)
  // rule 8: storing a proxy stores plain
  const a = signal(deep({ n: { v: 1 } }))
  const b = signal(deep({}))
  b().m = a().n
  log('rule8 stored plain', raw(b()).m === raw(a().n), 'read back proxy', b().m !== raw(b()).m)
  // rule 9: raw writes not tracked
  let r9 = 0
  effect(() => { a().n.v; r9++ })
  r9 = 0
  raw(a().n).v = 5
  log('rule9 raw write untracked runs', r9)
  // JSON
  log('rule10 JSON', JSON.stringify(a()))
  // Map without collections entry
  const m = deep(new Map([[1, 2]]))
  log('Map without qat/deep/collections proxied?', raw(m) !== m)
  // batch
  const x = signal(0), y = signal(0)
  let rb = 0
  effect(() => { x(); y(); rb++ })
  rb = 0
  batch(() => { x.set(1); y.set(2) })
  log('batch notifies once', rb)
  // Object.is
  const z = signal(NaN)
  let rz = 0
  effect(() => { z(); rz++ })
  rz = 0
  z.set(NaN)
  log('Object.is NaN no notify', rz)
  // iteration depends on every element
  const it = signal(deep([{ v: 1 }, { v: 2 }]))
  let ri = 0
  effect(() => { for (const e of it()) e; ri++ })
  ri = 0
  it()[1].v = 3
  log('rule5 for-of reruns on nested element field change?', ri)
  ri = 0
  it()[1] = { v: 9 }
  log('rule5 for-of reruns on element replaced', ri)
})
await import(Q + 'deep-collections.js')
const m2 = deep(new Map([[1, 2]]))
log('Map with qat/deep/collections proxied?', raw(m2) !== m2)
class Sub extends Map {}
const m3 = deep(new Sub())
log('Map subclass proxied?', raw(m3) !== m3)
