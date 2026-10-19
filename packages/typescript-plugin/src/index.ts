/**
 * A TypeScript server plugin (`compilerOptions.plugins` or an editor's `typescriptServerPlugins`):
 * `.ts`/`.tsx` files importing `.qx` get the component's real types, completion and go-to-definition
 * into the `.qx` source. `.qx` documents themselves are served by `qat lsp`.
 */
import { createLanguageServicePlugin } from '@volar/typescript/lib/quickstart/createLanguageServicePlugin.js'
import { createQatLanguagePlugin } from '@qat/language'

// bundled as CommonJS: locate the macro typings through the installed compiler
const env = require.resolve('@qat/compiler/qx-env.d.ts')
const plugin = createLanguageServicePlugin(() => ({ languagePlugins: [createQatLanguagePlugin<string>((id) => id, { env })] }))
// tsserver requires the factory itself as the module value
module.exports = plugin
