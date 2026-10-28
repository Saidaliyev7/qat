// qat/test's transform: a component compiled for a test — as a recording build compiles it (its
// state, handlers and bound nodes named by graph id through @qat/devtools/hot, so a failing
// assertion names the nodes), with its effect() and watch() counted (counter.js).
import { compile } from '@qat/compiler'

/**
 * `code` (compiled output) with qat's effect and watch imported from the counter instead
 * @param {string} code
 * @param {string} [counter] the counter module's specifier
 */
export function countable(code, counter = '@qat/test/counter') {
  let names = /** @type {string[]} */ ([])
  const out = code.replace(/^import \{([^}]*)\} from 'qat'(;?)$/m, (m, list, semi) => {
    const kept = list.split(',').map((/** @type {string} */ s) => s.trim()).filter(Boolean)
    names = kept.filter((/** @type {string} */ n) => n === 'effect' || n === 'watch')
    if (!names.length) return m
    const rest = kept.filter((/** @type {string} */ n) => !names.includes(n))
    // (on the same line: the source map's lines stay)
    return (rest.length ? `import { ${rest.join(', ')} } from 'qat'; ` : '') + `import { ${names.join(', ')} } from ${JSON.stringify(counter)}${semi}`
  })
  return out
}

/**
 * A `.qx`/`.tsx` source compiled for a test: recording (graph ids), effects counted; errors thrown
 * @param {string} source
 * @param {string} filename
 * @param {string} record the file's path in the graph (`src/cart.qx`)
 */
export function compileForTest(source, filename, record) {
  const r = compile(source, { filename, record, extractCss: true })
  const errors = r.diagnostics.filter((d) => d.severity === 'error')
  if (errors.length) throw new Error(`${filename}: ${errors.map((d) => `${d.code} ${d.line}:${d.col} ${d.message}`).join('\n')}`)
  return { code: countable(r.code), map: r.map }
}
