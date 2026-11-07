// A local Angular component in a Qat app (Phase 10 B1): its `.ts` file compiled for Angular's JIT
// mode, as the Angular CLI compiles one for JIT — TypeScript with Angular's own transform
// (`@angular/compiler-cli/private/tooling`), which downlevels the decorators and declares what JIT
// cannot see in a field's initializer (signal inputs, models, outputs, queries). The page then
// compiles the template with `@angular/compiler` when the component is first created; the bridge
// (@qatjs/bridge-angular/island) loads it. TypeScript and @angular/compiler-cli are the app's own.
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

/** a `.ts` file that declares an Angular component */
export const isAngularComponent = (/** @type {string} */ file, /** @type {string} */ code) => /\.m?ts$/.test(file) && /from\s+['"]@angular\/core['"]/.test(code) && /@Component\s*\(/.test(code)

/** @type {Map<string, Promise<{ ts: any, transform: any }>>} */ const tools = new Map()

/**
 * `code` (an Angular component's .ts) as JavaScript for Angular's JIT mode
 * @param {string} code
 * @param {string} file absolute
 * @param {string} root the app (TypeScript and @angular/compiler-cli are resolved from it)
 * @returns {Promise<string>}
 */
export async function angularJit(code, file, root) {
  if (!tools.has(root))
    tools.set(
      root,
      (async () => {
        const req = createRequire(join(root, 'package.json'))
        let ts
        let tooling
        try {
          const at = req.resolve('@angular/compiler-cli/private/tooling')
          // (the TypeScript Angular's tooling resolves — its classic API, whatever the app's is: 14)
          ts = createRequire(at)('typescript')
          tooling = await import(pathToFileURL(at).href)
        } catch {
          throw new Error(`an Angular component (${file}) needs typescript and @angular/compiler-cli in ${root}: npm i -D typescript @angular/compiler-cli`)
        }
        return { ts, transform: tooling.constructorParametersDownlevelTransform }
      })(),
    )
  const { ts, transform } = /** @type {{ ts: any, transform: any }} */ (await tools.get(root))
  const options = { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, experimentalDecorators: true, useDefineForClassFields: false, noResolve: true, noLib: true, isolatedModules: true, sourceMap: false, inlineSourceMap: true, inlineSources: true }
  const host = ts.createCompilerHost(options)
  const read = host.getSourceFile.bind(host)
  host.getSourceFile = (/** @type {string} */ name, /** @type {any} */ v) => (name === file ? ts.createSourceFile(name, code, ts.ScriptTarget.ES2022, true) : read(name, v))
  const program = ts.createProgram([file], options, host)
  let out = ''
  program.emit(program.getSourceFile(file), (/** @type {string} */ name, /** @type {string} */ text) => void (name.endsWith('.js') && (out = text)), undefined, false, { before: [transform(program)] })
  return out
}
