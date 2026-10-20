// AGENTS.md (and a CLAUDE.md that includes it), written by `qat init` (additions §6.1, D136): what
// an agent must know to write Qat right the first time — the React → Qat dictionary, the reserved
// names, one way per concept, the closure rule, the two surfaces, and `qat check --json`. Generated
// from the docs and the compiler, so it cannot drift from them; `qat init --agents` rewrites both.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { RESERVED } from '@qat/compiler'

/** the dictionary table from the docs' first page (shipped with the package, or the repository's) */
function dictionary() {
  const readme = [join(import.meta.dirname, '../docs/README.md'), join(import.meta.dirname, '../../../docs/README.md')].find(existsSync)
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
- **JSX:** \`class\` and \`for\` (not \`className\`/\`htmlFor\`); \`on:click\` (not \`onClick\`), with
  modifiers \`on:submit|prevent\`; \`bind:value={x}\` instead of value + onChange; \`ref={el}\`;
  \`class:active={b}\`, \`style:color={c}\`. Several root elements are fine; no fragments.
- **Control flow is blocks:** \`{if (a)} … {else} … {/if}\`, \`{for (const x of list)} <li key={x.id}>…</li> {/for}\`,
  \`{switch (v)} {case 1} … {/switch}\`, \`{try} … {catch (err)} … {/try}\` — not \`&&\`, \`? :\` or \`.map\` in JSX.
- **Async is \`load\`**, never \`await\` in a component body: \`let user = load(() => api.user(id))\`,
  then \`{if (user.loading)} … {/if}\` and \`user.data\`.
- **No config files.** Routes are \`src/routes.js\` (\`router({ '/': page('./pages/home.qx') })\`);
  styles are a \`<style>\` at the end of a \`.qx\` file (scoped to it).

## Two surfaces

- \`.qx\`: the language above (macros as globals, blocks, \`<style>\`).
- \`.tsx\` / \`.jsx\` importing \`qat\`: standard TypeScript JSX — \`import { state, If, For } from 'qat'\`,
  \`const n = state(0)\`, read \`n()\`, write \`n.set(v)\`, \`<If when={…}>\`, \`<For each={…}>\`.
  Use one surface per file; keep to the one the file already uses.

## Check your work

Run \`qat check --json\` after every edit. It prints \`[{ file, line, col, code, severity, message, fix? }]\`:
compiler and TypeScript diagnostics at \`.qx\` locations, each \`fix\` an edit you can apply. Fix
every error before you finish. \`qat explain <file>\` shows what each reactive value updates.
With MCP: \`qat mcp\` offers the same as tools (check, compile, explain, docs_search).
`
}

/** CLAUDE.md: Claude Code reads it; it includes AGENTS.md */
export const claudeMarkdown = () => `# CLAUDE.md

@AGENTS.md
`
