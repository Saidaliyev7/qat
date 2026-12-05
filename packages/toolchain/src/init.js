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
    'package.json': JSON.stringify({ name, private: true, type: 'module', scripts: { dev: 'qatjs dev', build: 'qatjs compress', preview: 'qatjs preview', check: 'qatjs check' }, dependencies: deps, devDependencies: { '@qatjs/toolchain': VERSION, typescript: TYPESCRIPT } }, null, 2) + '\n',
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
    // (the page's colours, light and dark by the system's setting: a project replaces them with its own)
    'src/global.css': `:root {
  color-scheme: light dark;
  font-family: system-ui, sans-serif;
  --bg: #ffffff;
  --text: #16181d;
  --muted: #5b6270;
  --line: #e3e6eb;
  --accent: #0a66c2;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #111317;
    --text: #eceef2;
    --muted: #a2a9b6;
    --line: #2a2e37;
    --accent: #6cb0ff;
  }
}
*,
*::before,
*::after {
  box-sizing: border-box;
}
body {
  margin: 0;
  background: var(--bg);
  color: var(--text);
  line-height: 1.5;
}
a {
  color: var(--accent);
}
`,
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
      <svg class="mark" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M2.835 8A10 10 0 0 1 21.165 8ZM2.202 10A10 10 0 0 0 2.202 14H21.798A10 10 0 0 0 21.798 10ZM2.835 16A10 10 0 0 0 12 22H23V16Z" />
      </svg>
      <h1>${name}</h1>
      <p class="lead">
        Your Qat app is running. Edit <code>src/pages/home.qx</code> and save: the page updates in place, and the count below stays.
      </p>
      <button on:click={() => count++}>Clicked {count} {count === 1 ? 'time' : 'times'}</button>
      <nav class="next" aria-label="Next steps">
        <a href="https://saidaliyev7.github.io/docs">Docs</a>
        <a href="https://saidaliyev7.github.io/ui">Components</a>
        <a href="https://github.com/Saidaliyev7/qat">GitHub</a>
      </nav>
    </main>
  )
}

<style>
.home { max-width: 34rem; margin: 0 auto; padding: 18vh 1.5rem 4rem; text-align: center; }
.mark { width: 3.5rem; height: 3.5rem; fill: var(--accent); }
h1 { margin: 1rem 0 0.5rem; font-size: 2.25rem; line-height: 1.15; letter-spacing: -0.02em; }
.lead { margin: 0 auto 2rem; max-width: 28rem; color: var(--muted); }
code { padding: 0.1em 0.35em; border: 1px solid var(--line); border-radius: 0.3rem; font-size: 0.9em; }
button { font: inherit; font-weight: 600; padding: 0.6rem 1.2rem; border: 0; border-radius: 0.5rem; background: #0a66c2; color: #ffffff; cursor: pointer; }
button:hover { background: #0957a6; }
button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.next { display: flex; justify-content: center; gap: 1.5rem; margin-top: 2.5rem; padding-top: 1.5rem; border-top: 1px solid var(--line); }
.next a { text-decoration: none; font-weight: 500; }
.next a:hover { text-decoration: underline; }
</style>
`,
    'src/pages/404.qx': `export default function NotFound() {
  return (
    <main class="missing">
      <h1>Not found</h1>
      <a href="/">Home</a>
    </main>
  )
}

<style>
.missing { max-width: 34rem; margin: 0 auto; padding: 18vh 1.5rem 4rem; text-align: center; }
h1 { margin: 0 0 1rem; font-size: 2.25rem; letter-spacing: -0.02em; }
</style>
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
