// dev.md:522 — is the docs' "formatted" example a fixed point of @qat/prettier-plugin?
import { readFileSync } from 'node:fs'
const root = new URL('../../../../', import.meta.url).pathname
const prettier = await import(root + 'packages/prettier-plugin/node_modules/prettier/index.mjs')
const plugin = await import(root + 'packages/prettier-plugin/dist/index.js')
const lines = readFileSync(root + 'docs/dev.md', 'utf8').split('\n')
let i = 521
while (!lines[i].startsWith('```')) i++
const body = []
for (i++; !lines[i].startsWith('```'); i++) body.push(lines[i])
const src = body.join('\n') + '\n'
const out = await prettier.format(src, { filepath: 'reviews.qx', plugins: [plugin.default ?? plugin] })
console.log(out === src ? 'FIXED POINT: docs example is what the plugin prints' : 'DIFFERS:\n' + out)
// a short inline block
const inline = 'export default function A({ n }) {\n  return <p>item{if (n !== 1)}s{/if}</p>;\n}\n'
console.log(await prettier.format(inline, { filepath: 'a.qx', plugins: [plugin.default ?? plugin] }))
