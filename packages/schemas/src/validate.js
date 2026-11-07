// SPDX-License-Identifier: MIT
// A small JSON Schema (2020-12) validator: the subset @qatjs/schemas' own schemas use, and nothing
// else. Keywords: type, const, enum, properties, required, additionalProperties, propertyNames,
// items, minItems, minimum, minLength, pattern, anyOf, oneOf, $ref (to #/$defs/… in the same
// schema). Annotations (title, description, $id, $schema) are ignored. An unknown keyword throws,
// so a schema never silently means less than it says (the tests cross-check every schema with Ajv).

const ANNOTATIONS = new Set(['$schema', '$id', 'title', 'description', '$defs'])
const KEYWORDS = new Set(['type', 'const', 'enum', 'properties', 'required', 'additionalProperties', 'propertyNames', 'items', 'minItems', 'minimum', 'minLength', 'pattern', 'anyOf', 'oneOf', '$ref'])

/** @typedef {{ path: string, message: string }} SchemaError */

/** @param {unknown} v */
const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v)

/** @param {unknown} a @param {unknown} b */
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/**
 * Validate `value` against `schema`; every error is `{ path, message }`, the path a JSON pointer
 * (`/exposes/./routes`). An empty array means valid.
 * @param {any} schema
 * @param {unknown} value
 * @returns {SchemaError[]}
 * @example validateSchema({ type: 'object', required: ['name'] }, {}) // [{ path: '', message: 'missing name' }]
 */
export function validateSchema(schema, value) {
  /** @type {SchemaError[]} */
  const errors = []
  walk(schema, value, '', schema, errors)
  return errors
}

/**
 * @param {any} s @param {any} v @param {string} path @param {any} root @param {SchemaError[]} out
 */
function walk(s, v, path, root, out) {
  if (s === true || s == null) return
  if (s === false) return void out.push({ path, message: 'not allowed' })
  for (const k of Object.keys(s)) if (!KEYWORDS.has(k) && !ANNOTATIONS.has(k)) throw new Error(`@qatjs/schemas: unsupported keyword ${k} at ${path || '/'}`)
  if (s.$ref) {
    const m = /^#\/\$defs\/([\w-]+)$/.exec(s.$ref)
    if (!m || !root.$defs?.[m[1]]) throw new Error(`@qatjs/schemas: unresolvable $ref ${s.$ref}`)
    walk(root.$defs[m[1]], v, path, root, out)
  }
  const t = typeOf(v)
  if (s.type) {
    const types = /** @type {string[]} */ ([]).concat(s.type)
    const ok = types.some((x) => x === t || (x === 'integer' && t === 'number' && Number.isInteger(v)))
    if (!ok) return void out.push({ path, message: `expected ${types.join(' or ')}, got ${t}` })
  }
  if ('const' in s && !equal(s.const, v)) out.push({ path, message: `expected ${JSON.stringify(s.const)}, got ${JSON.stringify(v)}` })
  if (s.enum && !s.enum.some((/** @type {unknown} */ e) => equal(e, v))) out.push({ path, message: `expected one of ${s.enum.map((/** @type {unknown} */ e) => JSON.stringify(e)).join(', ')}, got ${JSON.stringify(v)}` })
  if (t === 'string') {
    if (s.minLength != null && /** @type {string} */ (v).length < s.minLength) out.push({ path, message: `shorter than ${s.minLength}` })
    if (s.pattern && !new RegExp(s.pattern, 'u').test(/** @type {string} */ (v))) out.push({ path, message: `does not match ${s.pattern}` })
  }
  if (t === 'number' && s.minimum != null && /** @type {number} */ (v) < s.minimum) out.push({ path, message: `less than ${s.minimum}` })
  if (t === 'array') {
    const a = /** @type {unknown[]} */ (v)
    if (s.minItems != null && a.length < s.minItems) out.push({ path, message: `fewer than ${s.minItems} items` })
    if (s.items != null) a.forEach((x, i) => walk(s.items, x, `${path}/${i}`, root, out))
  }
  if (t === 'object') {
    const o = /** @type {Record<string, unknown>} */ (v)
    for (const k of s.required ?? []) if (!(k in o)) out.push({ path, message: `missing ${k}` })
    for (const [k, x] of Object.entries(o)) {
      const at = `${path}/${k.replace(/~/g, '~0').replace(/\//g, '~1')}`
      if (s.propertyNames) {
        const before = out.length
        walk(s.propertyNames, k, at, root, out)
        if (out.length > before) out.splice(before, out.length - before, { path: at, message: `the name ${JSON.stringify(k)} is not allowed` })
      }
      if (s.properties && k in s.properties) walk(s.properties[k], x, at, root, out)
      else if (s.additionalProperties !== undefined) walk(s.additionalProperties, x, at, root, out)
    }
  }
  for (const [kw, need] of /** @type {const} */ ([['anyOf', 'any'], ['oneOf', 'one']])) {
    if (!s[kw]) continue
    const passed = s[kw].filter((/** @type {any} */ sub) => !validateSub(sub, v, path, root).length).length
    if (need === 'any' ? passed < 1 : passed !== 1) out.push({ path, message: need === 'any' ? 'matches none of the allowed forms' : `matches ${passed} of the forms, not exactly one` })
  }
}

/** @param {any} s @param {unknown} v @param {string} path @param {any} root */
function validateSub(s, v, path, root) {
  /** @type {SchemaError[]} */
  const out = []
  walk(s, v, path, root, out)
  return out
}
