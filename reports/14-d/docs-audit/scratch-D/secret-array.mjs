// docs/secrets.md:81 says `s.map(…)` reads the value's own: does it?
import { pkg } from './setup.mjs'
const { secret } = await import(pkg('qat/dist/secret.js'))
const s = secret([1, 2, 3])
let n = 0
s.forEach(() => n++)
console.log('map', s.map((x) => x * 2), 'forEach calls', n, 'filter', s.filter(() => true), 'length', s.length, 'includes(2)', s.includes(2), 'find', s.find((x) => x == 2))
const o = secret({ a: 1 })
console.log("'a' in o", 'a' in o, 'entries', Object.entries(o))
