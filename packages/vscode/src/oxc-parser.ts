/**
 * oxc-parser as the editor bundles see it (build.mjs, package.mjs): the same module, but no raw
 * transfer inside Electron. VS Code runs the language server and tsserver on Electron's Node, whose
 * V8 sandbox refuses the parser's multi-GiB ArrayBuffer ("Array buffer allocation failed"), while
 * oxc's own check only looks at the Node version. The compiler then parses through JSON instead.
 */
import { rawTransferSupported as supported } from 'oxc-parser'

export * from 'oxc-parser'
export const rawTransferSupported = (): boolean => !process.versions.electron && supported()
