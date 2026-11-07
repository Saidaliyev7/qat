// Angular ahead of time in a build (D269): what the Angular CLI's own build does, as a plugin of
// `qatjs compress` (and of a federated Angular remote's build).
//
//   - the app's Angular components: compiled by ngtsc (@angular/compiler-cli's program), in full —
//     their templates become render functions, their decorators static definitions;
//   - packages published partially compiled (Angular Material, the CDK: `ɵɵngDeclare*` calls) are
//     linked by Angular's linker (its Babel plugin) into the same full definitions;
//   - so nothing compiles a template in the browser: `@angular/compiler` resolves to an empty
//     module (the island's side-effect import included) and `ngJitMode` is false, which lets
//     @angular/core drop its JIT paths.
//
// `qatjs dev` keeps JIT (one file at a time, no program): angular.js.
import { readdirSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isAngularComponent } from './angular.js'
import { readFileSync } from 'node:fs'

/** the module `@angular/compiler` becomes in an AOT build */
export const NO_COMPILER = '\0qat-angular-no-jit'

/** what a build defines for Angular in AOT (on top of bridges.js's ANGULAR_DEFS) */
export const AOT_DEFS = { ngJitMode: 'false' }

/** the app's Angular component files (sources, not packages) */
function componentFiles(/** @type {string} */ root) {
  /** @type {string[]} */ const out = []
  const walk = (/** @type {string} */ d) => {
    for (const f of readdirSync(d)) {
      if (f === 'node_modules' || f === 'dist' || f.startsWith('.')) continue
      const p = join(d, f)
      if (statSync(p).isDirectory()) walk(p)
      else if (/\.m?ts$/.test(f) && !/\.(d|spec|test)\.ts$/.test(f) && isAngularComponent(p, readFileSync(p, 'utf8'))) out.push(p)
    }
  }
  walk(root)
  return out
}

/**
 * The AOT compiler of an app: `component(file)` gives a component file's JavaScript, compiled with
 * all the app's components in one ngtsc program (made once, on first use); `link(code, file)` links
 * a package module's partial declarations, null when it has none.
 * @param {string} root the app (TypeScript and @angular/compiler-cli are resolved from it)
 */
export function angularAot(root) {
  const req = createRequire(join(root, 'package.json'))
  /** @type {Promise<Map<string, string>> | null} */ let compiled = null
  /** @type {Promise<(code: string, file: string) => Promise<string>> | null} */ let linker = null
  const cli = () => {
    try {
      return req.resolve('@angular/compiler-cli')
    } catch {
      throw new Error(`qatjs compress: an Angular build needs typescript and @angular/compiler-cli in ${root}: npm i -D typescript @angular/compiler-cli`)
    }
  }
  /** every component of the app, in one program */
  const compileAll = async () => {
    const ng = await import(pathToFileURL(cli()).href)
    // (the TypeScript Angular's compiler takes — its classic API: an app on TypeScript 7, which has
    // none, still builds its Angular parts with the one @angular/compiler-cli resolves, 14)
    const ts = createRequire(cli())('typescript')
    const files = componentFiles(root)
    const options = {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'],
      skipLibCheck: true,
      useDefineForClassFields: false,
      noEmitOnError: false,
      declaration: false,
      sourceMap: false,
      // (Angular's options: full compilation; templates checked as the CLI's default does)
      compilationMode: 'full',
      strictTemplates: false,
      fullTemplateTypeCheck: true,
    }
    const host = ng.createCompilerHost({ options })
    /** @type {Map<string, string>} */ const out = new Map()
    host.writeFile = (/** @type {string} */ name, /** @type {string} */ text) => void (name.endsWith('.js') && out.set(key(name.replace(/\.js$/, '.ts')), text))
    const program = ng.createProgram({ rootNames: files, options, host })
    await program.loadNgStructureAsync()
    const errors = [...program.getNgStructuralDiagnostics(), ...program.getNgSemanticDiagnostics()].filter((d) => d.category === ts.DiagnosticCategory.Error)
    if (errors.length) throw new Error('qatjs compress: Angular (AOT):\n' + ts.formatDiagnostics(errors, { getCanonicalFileName: (/** @type {string} */ f) => f, getCurrentDirectory: () => root, getNewLine: () => '\n' }))
    program.emit()
    return out
  }
  // (TypeScript names a file with `/` on every OS, the bundler with the OS's separator: one key, 14 D)
  const key = (/** @type {string} */ f) => f.replaceAll('\\', '/')
  return {
    /** @param {string} file absolute */
    async component(file) {
      const out = await (compiled ??= compileAll())
      const js = out.get(key(file)) ?? out.get(key(file.replace(/\.mts$/, '.ts')))
      if (js == null) throw new Error(`qatjs compress: Angular (AOT) did not compile ${file}`)
      return js
    },
    /** @param {string} code @param {string} file */
    async link(code, file) {
      if (!code.includes('ɵɵngDeclare')) return null
      const run = await (linker ??= (async () => {
        // (Babel is @angular/compiler-cli's own dependency, resolved from it)
        const own = createRequire(cli())
        const babel = await import(pathToFileURL(own.resolve('@babel/core')).href)
        const plugin = (await import(pathToFileURL(join(dirname(own.resolve('@angular/compiler-cli/package.json')), 'bundles/linker/babel/index.js')).href)).default
        return async (/** @type {string} */ c, /** @type {string} */ f) => (await babel.transformAsync(c, { filename: f, configFile: false, babelrc: false, compact: false, sourceMaps: false, plugins: [[plugin, { linkerJitMode: false }]] })).code
      })())
      return run(code, file)
    },
  }
}

/**
 * The Rolldown plugin of an AOT build: partial declarations linked, `@angular/compiler` empty. The
 * app's components are compiled where the build transforms them (`aot.component(file)`).
 * @param {ReturnType<typeof angularAot>} aot
 */
export function angularAotPlugin(aot) {
  return {
    name: 'qat-angular-aot',
    resolveId(/** @type {string} */ id) {
      return id === '@angular/compiler' ? NO_COMPILER : null
    },
    load(/** @type {string} */ id) {
      return id === NO_COMPILER ? 'export {}' : null
    },
    async transform(/** @type {string} */ code, /** @type {string} */ id) {
      if (!/node_modules/.test(id) || !/\.m?js$/.test(id.split('?')[0])) return null
      const linked = await aot.link(code, id.split('?')[0])
      return linked == null ? null : { code: linked, moduleType: 'js' }
    },
  }
}
