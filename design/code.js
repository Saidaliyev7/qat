export const RUNTIME_BYTES = 4096;
export const bytes = (s) => new TextEncoder().encode(s).length;
export const fmtB = (n) => n.toLocaleString('en') + ' B';

const QAT = { state: 'state', s: 'state', derived: 'derived', d: 'derived', when: 'derived', load: 'load', l: 'load', remote: 'load', text: 'effect', attr: 'effect', on: 'effect', el: 'effect', mount: 'effect' };
const KW = new Set(['import','from','export','function','const','let','return','default','new','async','await','if','else','true','false','null','useState','useMemo']);
const RE = /(\/\/[^\n]*|'[^']*'|"[^"]*"|`[^`]*`|\{\/?(?:if|else)\}?|[A-Za-z_$][\w$]*|\d+(?:\.\d+)?|\s+|[^\sA-Za-z_$\d]+)/g;

export function tokenize(src, bind = {}) {
  let inTag = false;
  return src.split('\n').map((line, i) => {
    const raw = line.match(RE) || [];
    const toks = raw.map((t, j) => {
      const prev = raw.slice(0, j).reverse().find((x) => x.trim());
      const next = raw.slice(j + 1).find((x) => x.trim());
      let kind = 'plain';
      if (t.startsWith('//') || t.startsWith('#')) kind = 'comment';
      else if (/^['"`]/.test(t)) kind = 'string';
      else if (/^\d/.test(t)) kind = 'num';
      else if (KW.has(t) || /^\{\/?(if|else)/.test(t)) kind = 'kw';
      else if (bind[t]) kind = 'id';
      else if (QAT[t] && next && next.startsWith('(')) kind = 'qat';
      else if (/^[A-Za-z_$]/.test(t)) {
        if (prev === '<' || prev === '</' || (prev && prev.endsWith('<'))) { kind = 'tag'; inTag = true; }
        else if (inTag && next === '=') kind = 'attr';
        else if (next && next.startsWith('(')) kind = 'fn';
      } else if (/^\s+$/.test(t)) kind = 'space';
      else { kind = 'punct'; if (t.includes('>')) inTag = false; if (t.endsWith('<') || t === '</') inTag = true; }
      return { t, kind, id: bind[t] ? t : null, concept: bind[t] || (kind === 'qat' ? QAT[t] : null) };
    });
    return { n: i + 1, toks };
  });
}

export const BILL_BIND = { tip: 'state', total: 'derived', text: 'effect' };

export const BILL = `import { state, derived } from '@qatjs/core'

export function Bill({ amount }) {
  const tip = state(0)
  const total = derived(() => amount * (1 + tip() / 100))
  return (
    <p>
      <button onClick={() => tip(tip() + 5)}>Add 5 % tip</button>
      <strong>{total().toFixed(2)} ₼</strong>
    </p>
  )
}`;

export const BILL_COMPILED = `import { s, d, el, text, on } from '@qatjs/core/runtime'
export function Bill({ amount }) {
  const tip = s(0)
  const total = d(() => amount * (1 + tip() / 100))
  const p = el('p')
  on(el('button', 'Add 5 % tip', p), 'click', () => tip(tip() + 5))
  text(el('strong', null, p), () => total().toFixed(2) + ' ₼')
  return p
}`;

export const ACCOUNT_QX = `<section>
  {if user.pending}
    <p>Loading your account…</p>
  {else}
    <h2>{user().name}</h2>
  {/if}
</section>`;

export const ACCOUNT_TSX = `export function Account({ user }) {
  return (
    <section>
      {user.pending
        ? <p>Loading your account…</p>
        : <h2>{user().name}</h2>}
    </section>
  )
}`;

export const ACCOUNT_COMPILED = `import { el, text, when } from '@qatjs/core/runtime'
export function Account({ user }) {
  const s = el('section')
  when(s, user.pending, () => el('p', 'Loading your account…'), () => text(el('h2'), () => user().name))
  return s
}`;
export const ACCOUNT_BIND = { user: 'load', when: 'derived', text: 'effect' };

export const REACT_BEFORE = `function Total({ items }) {
  const [tip, setTip] = useState(10)
  const total = useMemo(
    () => items.reduce((s, i) => s + i.price, 0) * (1 + tip / 100),
    [items, tip]
  )
  return <strong>{total.toFixed(2)} ₼</strong>
}`;

export const QAT_AFTER = `function Total({ items }) {
  const tip = state(10)
  const total = derived(
    () => items.reduce((s, i) => s + i.price, 0) * (1 + tip() / 100)
  )
  return <strong>{total().toFixed(2)} ₼</strong>
}`;

export const CHECK_OUTPUT = `$ qatjs check --explore
Explored 1,284 event orderings in src/Checkout.qx

Race: submit can run before load(cart) settles
  1. click Pay            submit() reads cart()
  2. load(cart) settles   cart() changes after the order was sent
  The order is sent with the stale cart.

Fix: await cart.ready() in submit(), or disable Pay while cart.pending.
Wrote a failing test: src/Checkout.race-1.test.ts`;

export const MIGRATE_OUTPUT = `$ npx qatjs migrate ./src
Converted 212 of 219 components.
7 need a decision, listed in migrate-report.md with the line and the reason.`;
