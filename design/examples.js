export const RUNTIME_BYTES = 4096;

export const bytes = (s) => new TextEncoder().encode(s).length;
export const fmt = (n) => n < 1024 ? `${n} B` : `${(n / 1024).toFixed(1)} kB`;

const KW = new Set(['import','from','export','function','const','let','return','default','new','async','await','if','else','true','false','null']);
const RE = /(\/\/[^\n]*|'[^']*'|"[^"]*"|`[^`]*`|[A-Za-z_$][\w$]*|\d+(?:\.\d+)?|\s+|[^\sA-Za-z_$\d]+)/g;

export function tokenize(src, bind) {
  return src.split('\n').map((line, i) => ({
    n: i + 1,
    toks: (line.match(RE) || []).map((t) => {
      let kind = 'plain';
      if (t.startsWith('//')) kind = 'comment';
      else if (/^['"`]/.test(t)) kind = 'string';
      else if (KW.has(t)) kind = 'kw';
      else if (bind[t]) kind = 'id';
      return { t, kind, id: bind[t] ? t : null, concept: bind[t] || null };
    }),
  }));
}

export const EXAMPLES = {
  cart: {
    source: `import { state, derived } from '@qatjs/core'

export function Line({ name, price }) {
  const qty = state(1)
  const total = derived(() => qty() * price)
  return (
    <p>
      {name}: {qty()} × {price} ₼ = {total()} ₼
      <button onClick={() => qty(qty() + 1)}>Add one</button>
    </p>
  )
}`,
    compiled: `import { s, d, el, text, on } from '@qatjs/core/runtime'

export function Line({ name, price }) {
  const qty = s(1)
  const total = d(() => qty() * price)
  const p = el('p', name + ': ')
  text(p, qty)        // one node, written when qty changes
  text(p, ' × ' + price + ' ₼ = ')
  text(p, total)      // one node, written when total changes
  on(el('button', 'Add one', p), 'click', () => qty(qty() + 1))
  return p
}`,
    bindings: { qty: 'state', total: 'derived', text: 'effect' },
  },
  load: {
    source: `import { load } from '@qatjs/core'

export function Account({ id }) {
  const user = load(() => api.user(id))
  return (
    <section>
      {user.pending ? 'Loading your account…' : user().name}
      <button onClick={() => user.refresh()}>Refresh</button>
    </section>
  )
}`,
    compiled: `import { l, el, text, on, when } from '@qatjs/core/runtime'

export function Account({ id }) {
  const user = l(() => api.user(id))
  const s = el('section')
  text(s, when(user.pending, 'Loading your account…', () => user().name))
  on(el('button', 'Refresh', s), 'click', user.refresh)
  return s
}`,
    bindings: { user: 'load', when: 'derived', text: 'effect' },
  },
  federation: {
    source: `// shop/qat.config.js
export default {
  federation: {
    name: 'shop',
    expose: { './Checkout': './src/Checkout.jsx' },
  },
}

// account/src/Orders.jsx
import { Checkout } from 'shop/Checkout'

export function Orders() {
  return <Checkout currency="AZN" />
}`,
    compiled: `// account/dist/Orders.js
import { remote, mount } from '@qatjs/core/runtime'

// fetched once at runtime; the 4 kB runtime is shared, not duplicated
const Checkout = remote('shop', './Checkout')

export function Orders() {
  return mount(Checkout, { currency: 'AZN' })
}`,
    bindings: { Checkout: 'load', remote: 'load', mount: 'effect' },
  },
  derived: {
    source: `import { state, derived } from '@qatjs/core'

const price = state(4.2)
const qty = state(3)
const total = derived(() => price() * qty())

export function Total() {
  return <strong>{total().toFixed(2)} ₼</strong>
}`,
    compiled: `import { s, d, el, text } from '@qatjs/core/runtime'

const price = s(4.2)
const qty = s(3)
const total = d(() => price() * qty())

export function Total() {
  const node = el('strong')
  text(node, () => total().toFixed(2) + ' ₼')  // one node, two reads upstream
  return node
}`,
    bindings: { price: 'state', qty: 'state', total: 'derived', text: 'effect' },
  },
};
