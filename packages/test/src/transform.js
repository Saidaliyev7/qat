// qat/test's transform: a component compiled for a test — as a recording build compiles it (its
// state, handlers and bound nodes named by graph id through @qatjs/devtools/hot, so a failing
// assertion names the nodes), with its effect() and watch() counted (counter.js).
import { compile } from '@qatjs/compiler'

/**
 * `code` (compiled output) with qat's effect and watch imported from the counter instead
 * @param {string} code
 * @param {string} [counter] the counter module's specifier
 */
export function countable(code, counter = '@qatjs/test/counter') {
  let names = /** @type {string[]} */ ([])
  const out = code.replace(/^import \{([^}]*)\} from '@qatjs\/core'(;?)$/m, (m, list, semi) => {
    const kept = list.split(',').map((/** @type {string} */ s) => s.trim()).filter(Boolean)
    names = kept.filter((/** @type {string} */ n) => n === 'effect' || n === 'watch')
    if (!names.length) return m
    const rest = kept.filter((/** @type {string} */ n) => !names.includes(n))
    // (on the same line: the source map's lines stay)
    return (rest.length ? `import { ${rest.join(', ')} } from '@qatjs/core'; ` : '') + `import { ${names.join(', ')} } from ${JSON.stringify(counter)}${semi}`
  })
  return out
}

/**
 * A `.qx`/`.tsx` source compiled for a test: recording (graph ids), effects counted; errors thrown
 * @param {string} source
 * @param {string} filename
 * @param {string} record the file's path in the graph (`src/cart.qx`)
 * (`options`: more compile options — Phase 10a's equivalence test turns an optimization off)
 */
export function compileForTest(source, filename, record, counter = '@qatjs/test/counter', /** @type {Record<string, unknown>} */ options = {}) {
  // (the graph path, as the compiler makes the ids from it: `/` on every OS — the nodes registered
  // below are looked up by those ids, 14 D)
  record = record.replaceAll('\\', '/')
  const r = compile(source, { filename, record, extractCss: true, program: true, invariant: true, ...options })
  const errors = r.diagnostics.filter((d) => d.severity === 'error')
  if (errors.length) throw new Error(`${filename}: ${errors.map((d) => `${d.code} ${d.line}:${d.col} ${d.message}`).join('\n')}`)
  // (its signals' value domains, for golden(): appended, so the lines above do not move)
  const nodes = (/** @type {any} */ (r.meta).program?.nodes ?? []).filter((/** @type {any} */ n) => n.domain !== undefined || n.kind === 'component').map((/** @type {any} */ n) => ({ id: n.id, kind: n.kind, ...(n.domain !== undefined ? { domain: n.domain } : {}) }))
  // (and each component its graph id, which golden() finds its props and states by — the recording
  // wrapper hides its name; the test's own module, never a build)
  const ids = nodes.filter((/** @type {any} */ n) => n.kind === 'component' && /^[A-Za-z_$][\w$]*$/.test(n.id)).map((/** @type {any} */ n) => `typeof ${n.id} == 'function' && (${n.id}.qatId = ${JSON.stringify(`${record}#${n.id}`)});`).join(' ')
  const tail = nodes.length ? `\nimport { graph as __qat_graph } from ${JSON.stringify(counter)}; __qat_graph(${JSON.stringify(record)}, ${JSON.stringify(nodes)}); ${ids}\n` : ''
  // (each handler tagged with its graph id, for explore(): on the same lines, the import appended)
  const tagged = r.code.includes('hot.h(') ? r.code.replace(/\bhot\.h\(/g, '__qat_h(hot, ') + `\nimport { h as __qat_h } from ${JSON.stringify(counter)}\n` : r.code
  return { code: countable(tagged, counter) + tail, map: r.map }
}
