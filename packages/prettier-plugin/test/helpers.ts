// Test helpers: format through Prettier's API with the plugin, and compare compiled programs.
import { compile } from '@qatjs/compiler'
import * as prettier from 'prettier'
// (TypeScript 6's API: the parser of these helpers; TypeScript 7 has no JavaScript API)
import ts from 'typescript-6'
import plugin from '../src'

/** format `.qx` source the way an editor or `prettier --write` does (parser picked from the extension) */
export const format = (source: string, options: prettier.Options = {}) => prettier.format(source, { filepath: 'input.qx', plugins: [plugin], ...options })

export const compiled = (source: string) => compile(source, { filename: 'input.qx', extractCss: true })

export const errors = (source: string) => compiled(source).diagnostics.filter((d) => d.severity === 'error').map((d) => `${d.code} ${d.line}:${d.col} ${d.message}`)

const PROPERTY_NAMED = new Set([
  ts.SyntaxKind.PropertyAssignment, ts.SyntaxKind.MethodDeclaration, ts.SyntaxKind.PropertyDeclaration, ts.SyntaxKind.GetAccessor, ts.SyntaxKind.SetAccessor,
])

/**
 * The shape of a JavaScript program: node kinds in tree order with identifier names and literal
 * values — no positions, whitespace, comments, parentheses, quote styles or number spellings.
 * Two programs with the same shape behave the same, up to runs of spaces in strings (JSX text).
 */
export function shape(code: string): string[] {
  const out: string[] = []
  const name = (n: ts.Node) => {
    if (ts.isIdentifier(n) || ts.isStringLiteral(n) || ts.isPrivateIdentifier(n)) out.push('key:' + n.text)
    else if (ts.isNumericLiteral(n)) out.push('key:' + Number(n.text))
    else visit(n)
  }
  const visit = (n: ts.Node): void => {
    if (ts.isParenthesizedExpression(n)) return visit(n.expression)
    if (ts.isIdentifier(n) || ts.isPrivateIdentifier(n)) out.push('id:' + n.text)
    // (runs of spaces as one: Prettier writes meaningful JSX whitespace as a single space, in .tsx too)
    else if (ts.isStringLiteral(n)) out.push('str:' + JSON.stringify(n.text.replace(/ {2,}/g, ' ')))
    else if (ts.isNumericLiteral(n)) out.push('num:' + Number(n.text))
    else if (ts.isBigIntLiteral(n) || ts.isRegularExpressionLiteral(n) || ts.isTemplateLiteralToken(n)) out.push(ts.SyntaxKind[n.kind] + ':' + n.text)
    else out.push(ts.SyntaxKind[n.kind] + (ts.isVariableDeclarationList(n) ? ':' + (n.flags & ts.NodeFlags.BlockScoped) : ''))
    if (PROPERTY_NAMED.has(n.kind)) {
      const named = n as ts.PropertyAssignment
      name(named.name)
      ts.forEachChild(n, (c) => (c === named.name ? undefined : visit(c)))
    } else ts.forEachChild(n, visit)
  }
  const file = ts.createSourceFile('out.js', code, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS)
  if ((file as any).parseDiagnostics?.length) throw new Error('not JavaScript: ' + (file as any).parseDiagnostics[0].messageText)
  ts.forEachChild(file, visit)
  return out
}

/** CSS compared after Prettier's own normalization (the scoped CSS the compiler emits) */
export const cssShape = async (css: string | null) => (css === null ? null : (await prettier.format(css, { parser: 'css' })).replace(/\s+/g, ' '))
