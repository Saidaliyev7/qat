// AGENTS.md (and a CLAUDE.md that includes it), written by `qatjs init` (additions §6.1, D136): what
// an agent must know to write Qat right the first time — the React → Qat dictionary, the reserved
// names, one way per concept, the closure rule, the two surfaces, and `qatjs check --json`. Generated
// from the docs and the compiler, so it cannot drift from them; `qatjs init --agents` rewrites both.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { RESERVED } from '@qatjs/compiler'

/** the dictionary table from the docs' page on migrating (shipped with the package, or the repository's) */
function dictionary() {
  const readme = [join(import.meta.dirname, '../docs/migrate.md'), join(import.meta.dirname, '../../../docs/migrate.md')].find(existsSync)
  const text = readme ? readFileSync(readme, 'utf8') : ''
  return /\| React \| Qat \|[\s\S]*?\n(?=\n)/.exec(text)?.[0].trim() ?? '| React | Qat |\n|---|---|\n| `useState` | `state` |'
}

export function agentsMarkdown() {
  return `# AGENTS.md — writing Qat

This app uses **Qat**. Components look like React's, but they run **once**: updates go to the DOM
nodes that read a value, never by re-running the component. Do not write React here.

## React → Qat

${dictionary()}

## Rules

- **One way per concept.** \`state\` (a value), \`derived\` (computed from others), \`load\` (async data),
  \`effect\` (side effect that re-runs), \`watch(x, (now, before) => …)\` (react to one value),
  \`mount\` / \`unmount\` (lifecycle). No hooks, no dependency arrays, no \`memo\`, no \`useCallback\`.
- **Reserved names** in \`.qx\` files (compiler macros: never import, declare or shadow them):
  \`${RESERVED.join(' ')}\`
- **Write state directly:** \`count++\`, \`items.push(x)\`, \`user = next\`. Read it as a plain name:
  \`{count}\`, \`count * 2\`.
- **The closure rule:** a \`state\` read inside a function is read when the function runs. Passing
  \`x\` to a function passes its current *value*; to pass the live signal, pass \`ref(x)\` or \`() => x\`.
  An imported signal or store, or one a call gave (\`const q = query('q', '')\`), reads the same way
  in the JSX and in a function written in the component's body: \`q\` is its value, \`q.set(v)\` and
  \`ref(q)\` the signal. Code that setup runs directly reads an import as written: \`count()\`.
- **JSX:** \`class\` and \`for\` (not \`className\`/\`htmlFor\`); \`on:click\` (React's \`onClick\` works on
  elements, without modifiers), with modifiers \`on:submit|prevent\`, \`on:input|debounce:300\`,
  \`on:keydown|key:Enter\` (a number or key is always written: no defaults); gestures \`on:outside\`,
  \`on:escape\`, \`on:swipe:left\`, \`on:drag\`; \`bind:value={x}\` instead of value + onChange; \`ref={el}\`;
  \`class:active={b}\`, \`style:color={c}\`. Several root elements are fine; no fragments.
- **Control flow is blocks:** \`{if (a)} … {else} … {/if}\`, \`{for (const x of list)} <li key={x.id}>…</li> {/for}\`,
  \`{switch (v)} {case 1} … {/switch}\`, \`{try} … {catch (err)} … {/try}\` — not \`&&\`, \`? :\` or \`.map\` in JSX.
- **Async is \`load\`**, never \`await\` in a component body: \`let user = load(() => api.user(id))\`,
  then \`{if (user.loading)} … {/if}\` and \`user.data\`.
- **No config files.** Routes are \`src/routes.js\` (\`router({ '/': page('./pages/home.qx') })\`);
  styles are a \`<style>\` at the end of a \`.qx\` file (scoped to it). The few project settings live in
  \`package.json#qat\`: \`adapter\`, \`base\`, \`plugins\`, \`lint\`, \`site\`, and \`vitals: { endpoint, window }\`
  (where \`qatjs budget\` and the dev panel read field vitals: a path on the app's own server such as
  \`/vitals\`, or a local file; another origin is the warning \`QX-VITALS-FOREIGN-ENDPOINT\`).

## APIs at a glance

- **Routes** (\`src/routes.js\`): \`router({ '/': page('./pages/home.qx'), '/users/:id': page('./pages/user.qx', { load: ({ params, query, signal }) => fetch(\`/api/users/\${params.id}\`).then((r) => r.json()) }), '*': page('./pages/404.qx') })\`.
  A route's \`load\` gets \`{ params, query, signal, parent }\` — params are under \`params\` — and the
  page gets its result as the prop \`data\`. Nested pages: \`layout('./layouts/shell.qx', { … })\`,
  whose markup has a \`<qat-outlet />\` where the child page goes. Guards: \`guard(() => cond, page(…), { redirect: '/' })\`.
  Links are plain \`<a href="/users/2">\` (the router handles them); in code: \`import { navigate, params, query } from '@qatjs/router'\` —
  \`navigate('/x')\`, \`params().id\`, \`const page = query('page', 1)\` (a signal bound to \`?page=\`:
  \`{page}\` in markup, \`page()\` in code — also inside \`load(() => …)\` — and \`page.set(2)\`).
- **Data in a component:** \`let users = load(() => fetch('/api/users').then((r) => r.json()))\` gives
  \`users.loading\`, \`users.data\`, \`users.error\`, \`users.reload()\`, \`users.mutate((d) => …)\`; it re-runs
  when a value it reads changes.
- **Shared state:** \`import { store } from '@qatjs/store'\` — \`export const cart = store({ state: { items: [] }, derived: { count: (s) => s.items.length }, actions: { add(s, item) { s.items.push(item) } }, persist: 'local' })\`;
  in \`.qx\` markup read \`{cart.count}\`; in code call it: \`cart.items()\`; actions: \`cart.add(x)\`. A module-level \`signal(0)\` from \`qat\` works the same way (\`{n}\` in markup, \`n()\`/\`n.set(v)\` in code).
- **Forms:** \`import { form } from '@qatjs/form'\` — \`let f = form({ email: { type: 'email', required: true } })\`,
  \`<form novalidate on:submit={f.submit(save)}>\`, \`<input ref={f.field('email')} />\`, \`f.errors.email\`, \`f.submitting\`.
- **Styles:** a \`<style>\` block at the end of the \`.qx\` file, scoped to it.

## Two surfaces

- \`.qx\`: the language above (macros as globals, blocks, \`<style>\`).
- \`.tsx\` / \`.jsx\` importing \`qat\`: standard TypeScript JSX — \`import { state, If, For } from '@qatjs/core'\`,
  \`const n = state(0)\`, read \`n()\`, write \`n.set(v)\`, \`<If when={…}>\`, \`<For each={…}>\`.
  Use one surface per file; keep to the one the file already uses.

## Check your work

Run \`qatjs check --json\` after every edit. It prints \`{ $schema, version, diagnostics: [{ file, line, col, code, severity, message, fix? }] }\`:
compiler and TypeScript diagnostics at \`.qx\` locations, each \`fix\` an edit you can apply. Fix
every error before you finish. \`qatjs explain <file>\` shows what each reactive value updates.
With MCP: \`qatjs mcp\` offers the same as tools (check, compile, explain, docs_search).
`
}

/** CLAUDE.md: Claude Code reads it; it includes AGENTS.md */
export const claudeMarkdown = () => `# CLAUDE.md

@AGENTS.md
`
