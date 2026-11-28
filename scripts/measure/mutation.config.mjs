// Vitest's config for scripts/measure/secret-mutation.mjs: the repository's, with the compiler's
// `./secrets` resolved to the mutant in QAT_MUTANT
import base from '../../vitest.config.js'

export default { ...base, resolve: { ...base.resolve, alias: [...(base.resolve?.alias ?? []), { find: /^\.\/secrets$/, replacement: process.env.QAT_MUTANT }] } }
