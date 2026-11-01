// Security review 14-d: what the runtime Secret wrapper (qat/secret) lets through when the
// compiler is not watching (third-party code, a bridged component, `as any`).
// Run: node reports/14-d/security/secret-runtime.mjs
import { inspect } from 'node:util'
import { secret } from '../../../packages/qat/dist/secret.js'

const card = secret({ number: '4111 1111 1111 1111', holder: 'Ada', cvc: '123' })
const tok = secret('eyJhbGciOiJIUzI1NiJ9.SECRET-TOKEN')
const list = secret(['tok-a', 'tok-b'])
const tryIt = (f) => {
  try {
    return f()
  } catch (e) {
    return 'throws: ' + (e.name || e.message)
  }
}

const out = {
  'JSON.stringify({card})': JSON.stringify({ card }),
  '`${tok}`': `${tok}`,
  "'Bearer ' + tok": 'Bearer ' + tok,
  '{...card}': JSON.stringify({ ...card }),
  'card.number (a third-party lib reading a field)': card.number,
  'JSON.stringify({ n: card.number, c: card.cvc })': JSON.stringify({ n: card.number, c: card.cvc }),
  'Object.values(card)': JSON.stringify(Object.values(card)),
  'tok.length': tok.length,
  'Array.from({length: tok.length}, (_, i) => tok[i]).join("")': Array.from({ length: tok.length }, (_, i) => tok[i]).join(''),
  'list.map(x => x)': JSON.stringify(list.map((x) => x)),
  'list.join(",")': list.join(','),
  'list.slice()': JSON.stringify(list.slice()),
  '[...list]': tryIt(() => JSON.stringify([...list])),
  'util.inspect(tok) (Node console.log)': inspect(tok),
  'util.inspect(tok, {showProxy:true})': inspect(tok, { showProxy: true }),
  'structuredClone(tok)': tryIt(() => structuredClone(tok)),
}
for (const [k, v] of Object.entries(out)) console.log(k.padEnd(62), '=>', v)
