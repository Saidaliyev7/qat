/**
 * A TypeScript server plugin (`compilerOptions.plugins` or an editor's `typescriptServerPlugins`):
 * `.ts`/`.tsx` files importing `.qx` get the component's real types, completion and go-to-definition
 * into the `.qx` source. `.qx` documents themselves are served by `qatjs lsp`.
 */
import { createLanguageServicePlugin } from '@volar/typescript/lib/quickstart/createLanguageServicePlugin.js'
import { createQatLanguagePlugin } from '@qatjs/language'

// bundled as CommonJS: locate the macro typings through the installed compiler
const env = require.resolve('@qatjs/compiler/qx-env.d.ts')
const plugin = createLanguageServicePlugin(() => ({ languagePlugins: [createQatLanguagePlugin<string>((id) => id, { env })] }))
// tsserver requires the factory itself as the module value
module.exports = plugin
