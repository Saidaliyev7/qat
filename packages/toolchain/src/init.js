// `qatjs init [dir] [--shell | --remote <name>]` (main spec §9): a new app with no config file —
// package.json, index.html, src/main.js, src/routes.js, two pages, and AGENTS.md + CLAUDE.md for
// agents (D136). Naming follows D46: you
// import `@qatjs/core` and `@qatjs/*` packages; the compiler imports `qat/*` entry points for you.
// `--shell` / `--remote <name>` add qat.federate.js (the boot is inlined by qatjs dev and qat
// compress from it, so it always matches the installed @qatjs/federate).
// `--template admin | shop | docs` (9c A2, D252) starts from a whole app instead: templates/<name>/,
// its brand a placeholder, its messages in locales/en.json with locales/az.json to translate, its
// qat/ui components copied in by `qatjs add`, a CI workflow and a README for the first hour.
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { agentsMarkdown, claudeMarkdown } from './agents.js'
import { RANGE as VERSION } from './version.js'

/** the TypeScript a new project is given: 7, whose checker is native (D361) */
const TYPESCRIPT = '7.0.2'

/**
 * the files written (with `template`, a promise of them: its components are measured as they are copied)
 * @param {string} [dir]
 * @param {import('./types').InitOptions} [options]
 * @returns {string[] | Promise<string[]>}
 */
export function init(dir = '.', { shell = false, remote = null, agents = false, template = null, log = console.log } = {}) {
  dir = resolve(dir)
  // `qatjs init --agents`: AGENTS.md and CLAUDE.md (again) in an existing project
  if (agents) {
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'AGENTS.md'), agentsMarkdown())
    writeFileSync(join(dir, 'CLAUDE.md'), claudeMarkdown())
    log?.(`qatjs init --agents → ${dir}: AGENTS.md, CLAUDE.md`)
    return ['AGENTS.md', 'CLAUDE.md']
  }
  if (existsSync(dir) && readdirSync(dir).filter((f) => !f.startsWith('.')).length) throw new Error(`qatjs init: ${dir} is not empty`)
  const name = basename(dir).toLowerCase().replace(/[^a-z0-9-]+/g, '-') || 'app'
  if (template) return fromTemplate(dir, name, template, log)
  // (the language's macros compile to these: `load(…)` to @qatjs/load, `form(…)` to @qatjs/form —
  // missing, dev's page was blank on the first `load`, quick-start Q3, 14 D)
  // (and TypeScript 7 for `qatjs check`: the native checker. With no TypeScript of its own a project
  // was checked by the 6.x the toolchain brings for editors — three times slower on a new app, D361)
  const deps = { '@qatjs/core': VERSION, '@qatjs/router': VERSION, '@qatjs/load': VERSION, '@qatjs/form': VERSION, ...(shell || remote ? { '@qatjs/federate': VERSION } : {}) }
  /** @type {Record<string, string>} */
  const files = {
    'package.json': JSON.stringify({ name, private: true, type: 'module', scripts: { dev: 'qatjs dev', compress: 'qatjs compress', preview: 'qatjs preview', check: 'qatjs check' }, dependencies: deps, devDependencies: { '@qatjs/toolchain': VERSION, typescript: TYPESCRIPT } }, null, 2) + '\n',
    '.gitignore': 'node_modules\ndist\nenv.d.ts\nglob.d.ts\nremotes.d.ts\nsrc/routes.d.ts\nqat.profile.json\n.env.local\n.env.*.local\n',
    'index.html': `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${name}</title>
    <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
    <link rel="stylesheet" href="/src/global.css" />
  </head>
  <body>
    <div id="app"></div>
    <script type="module" src="/src/main.js"></script>
  </body>
</html>
`,
    'AGENTS.md': agentsMarkdown(),
    'CLAUDE.md': claudeMarkdown(),
    // (the Qat favicon, @qatjs/brand's — 9b B1; a project replaces it with its own)
    'public/favicon.svg': readFileSync(new URL('../templates/favicon.svg', import.meta.url), 'utf8'),
    'src/global.css': ':root { font-family: system-ui, sans-serif; }\nbody { margin: 0; }\n',
    'src/main.js': `import { render } from '@qatjs/core'
import routes from './routes.js'

render(routes, document.getElementById('app'))
`,
    'src/routes.js': `// The route table: each page file is a split point. \`to\` (typed links) is generated from it.
import { page, router } from '@qatjs/router'

export default router({
  '/': page('./pages/home.qx'),
  '*': page('./pages/404.qx'),
})
`,
    'src/pages/home.qx': `export default function Home() {
  let count = state(0)
  return (
    <main class="home">
      <h1>${name}</h1>
      <button on:click={() => count++}>Clicked {count} {count === 1 ? 'time' : 'times'}</button>
    </main>
  )
}

<style>
.home { max-width: 40rem; margin: 4rem auto; padding: 0 1rem; }
button { font: inherit; padding: 0.5rem 1rem; }
</style>
`,
    'src/pages/404.qx': `export default function NotFound() {
  return (
    <main>
      <h1>Not found</h1>
      <a href="/">Home</a>
    </main>
  )
}
`,
  }
  if (shell)
    files['qat.federate.js'] = `// A federation shell: its remotes (each one's qat.json). qatjs dev and qatjs compress put the boot
// inline in index.html; mount a remote's routes with remote('name', './routes') in routes.js.
export default {
  name: ${JSON.stringify(name)},
  remotes: {
    // payments: 'https://pay.example/qat.json',
  },
}
`
  if (remote) {
    files['qat.federate.js'] = `// A federation remote: what shells may import (qatjs federate writes dist/qat.json).
export default {
  name: ${JSON.stringify(remote)},
  exposes: { './routes': './src/remote-routes.js' },
}
`
    files['src/remote-routes.js'] = `// The routes a shell mounts with remote(${JSON.stringify(remote)}, './routes'): a table on its own.
import { page } from '@qatjs/router'

export default {
  '/': page('./pages/home.qx'),
}
`
  }
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, f)), { recursive: true })
    writeFileSync(join(dir, f), text)
  }
  log?.(`qatjs init → ${dir}\n  npm install\n  npx qatjs dev`)
  return Object.keys(files)
}

/** the templates (`qatjs init --template <name>`) and the qat/ui components each one copies in */
export const TEMPLATES = /** @type {Record<string, string[]>} */ ({
  admin: ['button', 'shell', 'input', 'select', 'table', 'badge', 'avatar', 'breadcrumb', 'dialog', 'list', 'timeline', 'toggle', 'toast', 'empty'],
  shop: ['shell', 'button', 'card', 'badge', 'input', 'form', 'toast', 'empty'],
  docs: ['shell', 'button', 'command', 'dialog', 'kbd'],
})

/** the files under `from`, relative, `_gitignore` written as `.gitignore` (a package cannot ship a dotfile npm keeps) */
/** @type {(from: string, rel?: string) => string[]} */
const walk = (from, rel = '') => readdirSync(join(from, rel)).flatMap((f) => (statSync(join(from, rel, f)).isDirectory() ? walk(from, join(rel, f)) : [join(rel, f)]))

/**
 * `qatjs init <dir> --template <name>`: the template's files with the app's name in them, its qat/ui
 * components (`qatjs add`), CI, AGENTS.md and CLAUDE.md
 * @param {string} dir
 * @param {string} name
 * @param {string} template
 * @param {((s: string) => void) | null | undefined} log
 */
async function fromTemplate(dir, name, template, log) {
  if (!(template in TEMPLATES)) throw new Error(`qatjs init: no template ${JSON.stringify(template)} (there are ${Object.keys(TEMPLATES).join(', ')})`)
  const from = fileURLToPath(new URL(`../templates/${template}`, import.meta.url))
  // (my-orders → "My Orders": the brand until you put yours)
  const title = name.split('-').filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ') || 'App'
  const fill = (/** @type {string} */ s) => s.replaceAll('__APP_NAME__', title).replaceAll('__app_name__', name).replaceAll('__QAT_RANGE__', VERSION)
  const written = []
  for (const f of walk(from)) {
    const to = f.replace(/(^|[\\/])_gitignore$/, '$1.gitignore')
    mkdirSync(dirname(join(dir, to)), { recursive: true })
    writeFileSync(join(dir, to), /\.(svg|png|woff2?)$/.test(f) ? readFileSync(join(from, f)) : fill(readFileSync(join(from, f), 'utf8')))
    written.push(to)
  }
  const extra = {
    '.github/workflows/ci.yml': readFileSync(new URL('../templates/ci.yml', import.meta.url), 'utf8'),
    'AGENTS.md': agentsMarkdown(),
    'CLAUDE.md': claudeMarkdown(),
  }
  for (const [f, text] of Object.entries(extra)) {
    mkdirSync(dirname(join(dir, f)), { recursive: true })
    writeFileSync(join(dir, f), text)
    written.push(f)
  }
  // the components: copied, the project's own from here on (src/ui/)
  if (TEMPLATES[template].length) await (await import('./add.js')).add(dir, TEMPLATES[template], { surface: 'qx', log: () => {} })
  log?.(`qatjs init --template ${template} → ${dir}\n  npm install\n  npx qatjs dev\n  (README.md: the first hour)`)
  return written
}
