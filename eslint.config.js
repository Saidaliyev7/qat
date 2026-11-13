// Layer discipline (spec §1.4): runtime → router/store/load/form → federate → toolchain → bridges.
// A package may import only packages in its own or a lower layer. Runtime packages take no
// third-party dependencies at all.
import tseslint from 'typescript-eslint'

const LAYERS = [
  ['qat'],
  // (@qatjs/stack and the report adapters: errors out of the page; @qatjs/policy: permissions)
  ['router', 'store', 'load', 'form', 'vitals', 'policy', 'stack', 'report-sentry', 'report-otel', 'vault'],
  ['federate', 'resume', 'devtools'],
  // (@qatjs/server is server-only code: Node built-ins, beside the toolchain)
  // (@qatjs/schemas: the JSON Schemas of the toolchain's files, and their reader; it imports nothing)
  ['server', 'schemas', 'graph', 'devtools-panel', 'compiler', 'language', 'toolchain', 'typescript-plugin', 'vscode', 'prettier-plugin', 'eslint-plugin', 'create-qatjs'],
  // (@qatjs/tanstack-query: an adapter over a third-party library, as a bridge is)
  ['bridge-react', 'bridge-angular', 'ui', 'tanstack-query'],
]
// (the runtime's folder is packages/qat; its package is @qatjs/core)
const spec = (pkg) => (pkg === 'qat' ? '@qatjs/core' : pkg === 'create-qatjs' ? pkg : `@qatjs/${pkg}`)
const RUNTIME = new Set(LAYERS.slice(0, 3).flat())

const layerRules = LAYERS.flatMap((layer, level) =>
  layer.map((pkg) => {
    const higher = LAYERS.slice(level + 1).flat()
    const patterns = higher.map((p) => ({
      group: [spec(p), `${spec(p)}/*`],
      message: `layer violation: ${pkg} (layer ${level}) must not import ${spec(p)} (a higher layer)`,
    }))
    // (@qatjs/core/i18n is over the runtime, built apart: it may import `@qatjs/core` itself, and nothing else;
    // @qatjs/core/cold, built apart too, also `@qatjs/core/deep` — its own package's entries, external in its build)
    if (pkg === 'qat') patterns.push({ regex: '^(?!\\.|@qatjs/core$|@qatjs/core/deep$|@qatjs/core/version$)', message: 'the qat runtime has no dependencies' })
    else if (RUNTIME.has(pkg))
      patterns.push({ regex: '^(?!\\.|@qatjs/)', message: 'runtime packages take no third-party dependencies' })
    return {
      files: [`packages/${pkg}/src/**/*.{ts,tsx,js}`],
      rules: { 'no-restricted-imports': ['error', { patterns }] },
    }
  }),
)

export default [
  { ignores: ['.claude/**', '**/dist/**', '**/.vscode-test/**', 'packages/eslint-plugin/test/fixtures/**', '**/node_modules/**', 'benchmarks/**/build/**', '**/test/.*/**', '**/test/e2e/.workspace/**', '**/test/__samples__/**'] },
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-expressions': 'off',
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/no-this-alias': 'off',
      'no-sequences': 'off',
    },
  },
  // type declarations use `{}` deliberately ("no extra props", ElementChildrenAttribute)
  { files: ['packages/*/types/**/*.d.ts'], rules: { '@typescript-eslint/no-empty-object-type': 'off' } },
  // CommonJS entry points loaded by editors (extension tests)
  { files: ['**/*.cjs'], rules: { '@typescript-eslint/no-require-imports': 'off' } },
  ...layerRules,
  // A request's path becomes a file in one place, fileOfURL (toolchain/src/paths.js), which says
  // null when the path leaves its folder. join() does not: `/@deps/..%2F..%2F…` served any file of
  // the machine from `qatjs dev` (D325). In the files that answer requests, a URL path (or a piece
  // of one) is not an argument of join() or resolve().
  {
    files: ['packages/toolchain/src/{dev,preview,modules,live-server,vault-server,hmr}.js'],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...['Identifier[name=/^(path|pathname|urlPath)$/]', 'CallExpression[callee.object.name=/^(path|pathname|urlPath)$/]', 'CallExpression[callee.name="decodeURIComponent"]', 'MemberExpression[object.name="url"]'].map((arg) => ({
          selector: `CallExpression[callee.name=/^(join|resolve)$/] > ${arg}`,
          message: 'a request’s path becomes a file through fileOfURL (paths.js), which refuses a path that leaves its folder; join() and resolve() do not',
        })),
      ],
    },
  },
]
