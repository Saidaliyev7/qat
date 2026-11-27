/**
 * A TypeScript server plugin (`compilerOptions.plugins` or an editor's `typescriptServerPlugins`):
 * `.ts`/`.tsx` files importing `.qx` get the component's real types, completion and go-to-definition
 * into the `.qx` source. `.qx` documents themselves are served by `qatjs lsp`.
 */
import { createLanguageServicePlugin } from '@volar/typescript/lib/quickstart/createLanguageServicePlugin.js'
import { createQatLanguagePlugin, plain } from '@qatjs/language'

// bundled as CommonJS: locate the macro typings through the installed compiler
const env = require.resolve('@qatjs/compiler/qx-env.d.ts')
const base = createLanguageServicePlugin(() => ({ languagePlugins: [createQatLanguagePlugin<string>((id) => id, { env })] }))
/**
 * And a link to no route, in a `.tsx` file, said as `qatjs check` and `qatjs lsp` say it:
 * TypeScript's text for it is the type of every route (D338, D351). The code stays TypeScript's.
 */
const plugin: typeof base = (modules) => {
  const made = base(modules)
  const ts = modules.typescript
  return {
    ...made,
    create(info) {
      const service = made.create(info)
      const semantic: (typeof service)['getSemanticDiagnostics'] = (file) =>
        service.getSemanticDiagnostics(file).map((d) => {
          const text = ts.flattenDiagnosticMessageText(d.messageText, '\n')
          const said = plain(d.code, text)
          return said === text ? d : { ...d, messageText: said }
        })
      // (Volar's service is a proxy that answers by name: a method written onto it is not read back)
      return new Proxy(service, { get: (target, key, receiver) => (key === 'getSemanticDiagnostics' ? semantic : Reflect.get(target, key, receiver)) })
    },
  }
}
// tsserver requires the factory itself as the module value
module.exports = plugin
