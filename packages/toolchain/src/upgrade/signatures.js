// The public surface by signature (Phase 12 A6, D309): each name a published entry point exports,
// with its type as TypeScript's checker writes it — a function's signatures, a class's constructor
// and members, an interface's members, a type alias's body — so a change to a parameter, a return
// type or an option is seen, not only a name that went. surface-types.json keeps them; the check
// prints the change as a `.d.ts` diff per entry point, and a name whose signature changed needs a
// ledger entry listing it (`exports`; kind `addition` when old code still compiles). qat/ui's `.qx`
// files keep their names only (surface.json). Repository-only: TypeScript is the toolchain's
// optional peer, loaded here.
import ts from 'typescript'
import { entryFiles } from './surface.js'

const F = ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.WriteArrowStyleSignature | ts.TypeFormatFlags.UseAliasDefinedOutsideCurrentScope

/** `<T, K extends keyof T>` of a declaration, as written */
const params = (/** @type {ts.Declaration | undefined} */ d) => {
  const tp = d && /** @type {any} */ (d).typeParameters
  return tp?.length ? `<${tp.map((/** @type {ts.Node} */ p) => p.getText()).join(', ')}>` : ''
}

/** one member: `name?: type` (methods as their signatures) */
function member(/** @type {ts.TypeChecker} */ c, /** @type {ts.Symbol} */ p) {
  const opt = p.flags & ts.SymbolFlags.Optional ? '?' : ''
  const ro = p.declarations?.some((d) => ts.getCombinedModifierFlags(d) & ts.ModifierFlags.Readonly) ? 'readonly ' : ''
  // (a well-known symbol's member: TypeScript's internal name carries a symbol id, `__@iterator@82`,
  // which moves with the program — another TypeScript, another lib — not with the API, 14 D)
  const name = p.name.replace(/^__@(\w+)@\d+$/, '[Symbol.$1]')
  return `${ro}${name}${opt}: ${c.typeToString(c.getTypeOfSymbol(p), undefined, F)}`
}

/** the members of an object type, call and construct signatures first */
function shape(/** @type {ts.TypeChecker} */ c, /** @type {ts.Type} */ t, /** @type {(p: ts.Symbol) => boolean} */ keep = () => true) {
  const out = [
    ...c.getSignaturesOfType(t, ts.SignatureKind.Call).map((s) => c.signatureToString(s, undefined, F)),
    ...c.getSignaturesOfType(t, ts.SignatureKind.Construct).map((s) => 'new ' + c.signatureToString(s, undefined, F)),
    ...c.getPropertiesOfType(t).filter(keep).map((p) => member(c, p)),
  ]
  for (const kind of [ts.IndexKind.String, ts.IndexKind.Number]) {
    const info = c.getIndexInfoOfType(t, kind)
    if (info) out.push(`[key: ${kind === ts.IndexKind.String ? 'string' : 'number'}]: ${c.typeToString(info.type, undefined, F)}`)
  }
  return out
}

/** an exported symbol, as the lines a `.d.ts` would hold for it */
function describe(/** @type {ts.TypeChecker} */ c, /** @type {ts.Symbol} */ s0) {
  const s = s0.flags & ts.SymbolFlags.Alias ? c.getAliasedSymbol(s0) : s0
  const d = s.declarations?.[0]
  /** @type {string[]} */ const out = []
  if (s.flags & ts.SymbolFlags.TypeAlias) out.push(`type${params(d)} = ${c.typeToString(c.getDeclaredTypeOfSymbol(s), undefined, F | ts.TypeFormatFlags.InTypeAlias)}`)
  if (s.flags & ts.SymbolFlags.Interface) out.push(`interface${params(s.declarations?.find(ts.isInterfaceDeclaration))} { ${shape(c, c.getDeclaredTypeOfSymbol(s)).join('; ')} }`)
  if (s.flags & ts.SymbolFlags.Class) {
    const statics = shape(c, c.getTypeOfSymbol(s), (p) => p.name !== 'prototype')
    out.push(`class${params(d)} { ${[...statics.map((x) => (x.startsWith('new ') ? x : 'static ' + x)), ...shape(c, c.getDeclaredTypeOfSymbol(s), (p) => !p.declarations?.some((d) => ts.getCombinedModifierFlags(d) & (ts.ModifierFlags.Private | ts.ModifierFlags.Protected)) && !p.name.startsWith('#'))].join('; ')} }`)
  } else if (s.flags & ts.SymbolFlags.Enum) out.push(`enum { ${c.getExportsOfModule(s).map((m) => m.name).join(', ')} }`)
  else if (s.flags & (ts.SymbolFlags.Function | ts.SymbolFlags.Variable)) {
    const t = c.getTypeOfSymbol(s)
    // (a function, or a const holding one: its signatures and its own properties — not `typeof x`)
    const anonymous = t.symbol && (t.symbol.flags & (ts.SymbolFlags.Function | ts.SymbolFlags.ObjectLiteral | ts.SymbolFlags.TypeLiteral | ts.SymbolFlags.Method)) && !(t.flags & ts.TypeFlags.Union)
    out.push(anonymous ? `{ ${shape(c, t).join('; ')} }` : c.typeToString(t, undefined, F))
  } else if (s.flags & ts.SymbolFlags.Module) out.push(`namespace { ${c.getExportsOfModule(s).map((m) => m.name).sort().join(', ')} }`)
  return out.join('\n')
}

/**
 * a run of string literals in a union in one order (`"a" | "b"`): the checker writes a union in its
 * types' creation order, which an unrelated edit can change
 */
const canonical = (/** @type {string} */ text) => text.replace(/"(?:[^"\\]|\\.)*"(?: \| "(?:[^"\\]|\\.)*")+/g, (run) => run.split(' | ').sort().join(' | '))

/**
 * the signatures of every published entry point at `root`: entry → name → its `.d.ts` text (paths
 * inside it relative to the repository)
 * @param {string} root
 * @returns {Record<string, Record<string, string>>}
 */
export function signatures(root) {
  const files = entryFiles(root)
  const program = ts.createProgram(Object.values(files), {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    allowJs: true,
    checkJs: true,
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    jsx: ts.JsxEmit.Preserve,
    lib: ['lib.es2023.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
    types: ['node'],
  })
  const c = program.getTypeChecker()
  const abs = root.replace(/\/$/, '') + '/'
  /** @type {Record<string, Record<string, string>>} */ const out = {}
  for (const entry of Object.keys(files).sort()) {
    const sf = program.getSourceFile(files[entry])
    const m = sf && c.getSymbolAtLocation(sf)
    /** @type {Record<string, string>} */ const names = {}
    if (m)
      for (const s of [...c.getExportsOfModule(m)].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)))
        names[s.name] = canonical(describe(c, s).split(abs).join('')).replace(/import\("node_modules\/\.pnpm\/[^"]*?node_modules\/([^"]+?)(\/index)?(\.d\.ts)?"\)/g, 'import("$1")')
    out[entry] = names
  }
  return out
}

/** a signature without its parameters' names: a renamed parameter is not a change to adapt to */
const unnamed = (/** @type {string} */ text) => text.replace(/([(,] *)(\.\.\.)?[\w$]+(\??):/g, '$1$2$3:')

/**
 * the names whose signature changed between `before` and `now` (names that came or went are
 * surface.json's; a parameter renamed is not a change), each `entry#name` with both texts
 * @param {Record<string, Record<string, string>>} before @param {Record<string, Record<string, string>>} now
 */
export function signatureChanges(before, now) {
  /** @type {{ id: string, entry: string, name: string, before: string, now: string }[]} */ const out = []
  for (const [entry, names] of Object.entries(now))
    for (const [name, text] of Object.entries(names)) {
      const was = (before[entry] ?? before[formerly(entry)])?.[name]
      // (the packages' names before the @qatjs scope, in the types too: a rename is not a change, 14 D)
      if (was !== undefined && unnamed(renamedTypes(was)) !== unnamed(text)) out.push({ id: `${entry}#${name}`, entry, name, before: was, now: text })
    }
  return out
}

/** an entry point's name before 0.9.0-rc.2's scoped-packages: @qatjs/core/x was qat/x, @qatjs/x was @qat/x */
const formerly = (/** @type {string} */ entry) => entry.replace(/^@qatjs\/core(?=\/|$)/, 'qat').replace(/^@qatjs\//, '@qat/')
/** a type's text with the packages' former names written as today's */
const renamedTypes = (/** @type {string} */ text) => text.replace(/(import\((["']))qat((?:\/[\w.-]+)*)(?=\2\))/g, '$1@qatjs/core$3').replace(/(import\(["'])@qat\/(?!js)/g, '$1@qatjs/')

/** the changes as a `.d.ts` diff, one block per entry point */
export function dtsDiff(/** @type {ReturnType<typeof signatureChanges>} */ changed) {
  /** @type {Map<string, string[]>} */ const by = new Map()
  const line = (/** @type {string} */ name, /** @type {string} */ text) => `export ${name}: ${text.replace(/\n/g, '\n    ')}`
  for (const x of changed) {
    if (!by.has(x.entry)) by.set(x.entry, [])
    by.get(x.entry)?.push(`- ${line(x.name, x.before)}`, `+ ${line(x.name, x.now)}`)
  }
  return [...by].map(([entry, lines]) => `--- ${entry}.d.ts\n+++ ${entry}.d.ts\n${lines.join('\n')}`).join('\n\n')
}
