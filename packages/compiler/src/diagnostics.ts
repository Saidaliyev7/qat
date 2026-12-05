/** Diagnostics: one registry of codes, messages and severities (SPEC §10). */
import { AZ, AZ_PHRASES } from './messages-az'

/** `info`: a fact about the setup, not a problem in the code (QX-TS7-NO-PLUGIN) */
export type Severity = 'error' | 'warning' | 'info'

export interface Edit {
  line: number
  col: number
  endLine: number
  endCol: number
  text: string
  /** 0-based offsets, for tools that prefer them */
  start: number
  end: number
}

export interface Fix {
  message: string
  edits: Edit[]
}

export interface Diagnostic {
  file: string
  line: number
  col: number
  endLine: number
  endCol: number
  code: string
  severity: Severity
  message: string
  fix?: Fix
  /** further fix-its after the first */
  fixes?: Fix[]
  /** what the message was made from (B6: `render` makes it again in the editor's language) */
  args?: Record<string, string>
  /** the args that are phrases of prose (9c B1): their English template and holes, which a locale says in its own words */
  phrases?: Record<string, [string, Record<string, string>]>
  /** other places that matter — where a block was opened, the component that declares the events — listed, never written into the message */
  related?: { file: string; line: number; col: number; message: string }[]
  /** 0-based offsets */
  start: number
  end: number
}

/**
 * code → [severity, the message, the fix line] (B6, D249): the message is one sentence — what ·
 * where · consequence — in sentence case, without a final period, an exclamation mark or an
 * "error:" prefix (the severity says it); the fix line is what to do, as actions (`render` puts it
 * after `→`, the machine fix-its' own titles first when there are some). {placeholders} are the
 * diagnostic's args; a location is a related location, never written into the sentence. The
 * Azerbaijani catalog is messages-az.ts; `test/diagnostics-templates.test.ts` holds both to this.
 */
export const DIAGNOSTICS: Record<string, [Severity, string, string]> = {
  // structure (scanner)
  'QX-BLOCK-UNCLOSED': ['error', '{{kind}} is never closed, so everything after it belongs to the block', 'Add {close}'],
  'QX-BLOCK-MISMATCH': ['error', '{close} closes {open}, where {expected} was expected', 'Write {expected} here, or close the inner block first'],
  'QX-BLOCK-STRAY': ['error', '{tag} stands outside {block}, where it has no meaning', 'Move it inside {block}'],
  'QX-BLOCK-SYNTAX': ['error', 'Malformed {tag}: {expected} was expected', 'Write it as {expected}'],
  'QX-BLOCK-ATTR': ['error', 'A block stands in an attribute, and only JSX children may hold one', 'Move it into the element’s children, or use a conditional expression'],
  'QX-STYLE-UNCLOSED': ['error', '<style> is never closed, so the rest of the file is read as CSS', 'Add </style>'],
  'QX-STYLE-CUSTOM': ['error', '`{name}` cannot be written so: a name in markup does not begin with a hyphen', 'Write a custom property as `style={{ \'{prop}\': … }}`'],
  'QX-STYLE-DUPLICATE': ['error', 'This is a second top-level <style>, and a file has one', 'Merge its rules into the first <style>'],
  'QX-PARSE': ['error', '{message}', 'Correct the syntax here'],
  'QX-ENTRY-IMPORT': ['error', '`{entry}` is imported by hand, and .qx files import it from the syntax they use', 'Remove this import'],
  // TypeScript
  'QX-TS-UNSUPPORTED': ['error', '{what} is not supported in .qx files', 'Move it to a .ts module and import it'],
  // macros
  'QX-REDECLARED': ['error', '`{name}` is declared twice in this scope, and JavaScript refuses the second', 'Rename one of them'],
  'QX-RESERVED': ['error', '`{name}` is a reserved Qat name and cannot be {how} in .qx files', 'Choose another name'],
  'QX-NOT-AVAILABLE': ['error', '`{name}` is not available yet', 'Remove it, or use the documented alternative'],
  'QX-MACRO-DECL': ['error', '`{name}(…)` stands alone, and it must initialize a variable', 'Write `let x = {name}(…)`'],
  'QX-MACRO-PLACEMENT': ['error', '`{name}` is used where it is not allowed: it is only allowed {where}', 'Move it to where it is allowed'],
  'QX-MACRO-ARGS': ['error', '`{name}` gets the wrong arguments: it expects {expected}', 'Pass {expected}'],
  'QX-DERIVED-ASSIGN': ['error', '`{name}` is derived and cannot be assigned', 'Change the state it derives from'],
  'QX-DERIVED-IMPURE': ['error', 'A derived value has a side effect ({what}), which would run at unpredictable times', 'Move the side effect into effect()'],
  'QX-ARROW-SOURCE': ['error', '`{name}(() => …)` {what}: in .qx `{name}` takes the expression itself, and the compiler makes the getter', 'Write `{example}`'],
  'QX-PROP-ASSIGN': ['error', '`{name}` is a prop, and props are read-only', 'Copy it into state: `let x = state({name})`'],
  'QX-ASYNC-SETUP': ['error', 'The component’s setup is async, and setup runs once, synchronously', 'Load the data with `let x = load(() => …)`'],
  'QX-REF-TARGET': ['error', '`ref({name})` names something that is neither state nor derived', 'Pass a state or derived variable'],
  'QX-EMIT-UNDECLARED': ['error', 'The event `{name}` is emitted but not declared in emits<…>()', 'Add `{name}` to emits<…>()'],
  'QX-EMIT-NO-EMITS': ['error', '`emit` is used, and no `let emit = emits<…>()` declares it', 'Declare `let emit = emits<…>()` first'],
  // lints
  'QX-REACTIVE-ARG': ['warning', '`{name}` is passed to `{callee}` by value, read once, so later changes do not reach it', 'Pass `ref({name})` or `() => {name}`'],
  'QX-BRIDGE-ISLAND': ['info', '`{name}` is a component of {framework}: it renders as an island, with {framework} on the page ({cost})', 'Keep it, or migrate it to a Qat component when its cost matters'],
  'QX-BRIDGE-ONLY': ['info', "This route's only interactive content is {framework} ({names}): the page carries {framework} for it", 'Consider migrating it: `qatjs migrate`'],
  'QX-INVARIANT': ['error', "The rule '{message}' does not hold ({where})", 'Find the change that broke it: `qatjs check --explore` searches the event orders that do'],
  'QX-INVARIANT-VIOLATED': ['error', "'{message}' breaks after {steps}: {reason}", '{fix}'],
  'QX-COMPRESS-UNRESOLVED': ['error', '"{name}" is imported but nothing resolves it ({what})', 'Add it to package.json and install it; a Node built-in: install its browser package (`events`, `stream-browserify`, …), the build uses it'],
  'QX-COMPRESS-NODE-GLOBAL': ['warning', "Node's `process` is read by {names}, and the browser has none of it", 'Install it, `npm i process`: the build then gives them its browser copy'],
  'QX-COMPRESS-DUPLICATE': ['error', '{name} is in this build {times}: {copies} — two copies share no state (signals, the renderer, the router’s route)', 'Install one copy, in a node_modules every importer of it resolves'],
  'QX-INSTALL-DUPLICATE': ['error', '{name} is installed {times}, at different versions: {copies} — two copies share no state (signals, the renderer, the router’s route)', 'Keep one: depend on it in one place of the workspace (one install, one lockfile)'],
  'QX-EXPLORE-UNMOCKED': ['error', '{name}: the exploration stopped — {what} reached the network outside a run (refused, not sent)', 'Make the request in the component (a `load`, a handler): a request made when a module loads, or after its component is gone, is no run’s'],
  'QX-INCREMENTAL-UNPROVED': ['warning', '`{name}` asks for delta mode, and the chain is left as written: {reason}', 'Write each callback in place, reading only its element, signals and constants (see docs/reactivity.md, "Large collections")'],
  'QX-INCREMENTAL-MISMATCH': ['error', '`{name}`: delta mode gave another result than the chain as written, at {stage}, element {element}', 'Report it: the result shown is the chain as written'],
  'QX-INVARIANT-UNMODELED': ['warning', "The rule '{message}' reads {reads}, which no event changes: --explore evaluates it, but cannot drive it", 'Read a `state`, `derived`, `load`, `form` or store field instead (or `now()` for the time)'],
  'QX-STATE-NEVER-WRITTEN': ['warning', '`{name}` is a state nothing writes, so it never changes: the build makes it a constant', 'Make it `const {name}`, or remove it'],
  'QX-STATIC-RUNTIME': ['error', '`static()` reads `{name}`, which only a browser has: it runs at build, in Node', 'Read it at run time instead, outside `static()`'],
  'QX-STATIC-FREE': ['error', '`static()` reads `{name}`, a value of this file: it runs at build, with imports and literals only', 'Import it, or write it inside the function'],
  'QX-STATIC-VALUE': ['error', '`static()` gave {what} at `{path}`, which a build cannot write as a literal', 'Return JSON, a Map, a Set, a Date or a typed array'],
  'QX-SNAPSHOT': ['warning', '`{name}` reads {reads} once, at setup, so where it is shown or read it never changes', 'Convert it to `let {name} = derived(…)`'],
  'QX-PROXY-ESCAPE': ['warning', '`{name}` is deep state, a proxy, passed to `{callee}` from `{source}`, which may not expect one', 'Pass `raw({name})`, or declare it with shallow()'],
  // JSX
  'QX-REACT-ATTR': ['error', '`{name}` is React syntax, which Qat does not read', 'Write `{replacement}`'],
  'QX-FRAGMENT': ['error', 'A fragment wraps the roots, and Qat needs none', 'Return the elements directly'],
  'QX-ADJACENT-ROOTS': ['error', 'Two root elements touch, with nothing between them', 'Separate them with a space or a line break'],
  'QX-HTML-NESTING': ['error', '{child} stands inside <{parent}>, where HTML does not allow it: the browser moves it out as it reads the markup, and what is bound there loses its place', '{fix}'],
  'QX-TAG-NAMESPACE': ['error', '<{name}> has a namespace, and markup has none: no element is made of it', 'Write the element by its own name, <{local}>, inside its <svg> or <math>'],
  'QX-CONTENT-TWICE': ['error', '`{name}` writes the whole content of <{tag}>, and the element has children too', 'Give it one or the other'],
  'QX-MARKUP-WRITE': ['error', '`{name}` is written where it is read to be shown, so showing it changes it and it is shown again, without end', 'Write it in a handler or in effect(), and show its value here'],
  'QX-HTML': ['warning', '`{name}` inserts markup as it is, unescaped, so untrusted text could run as code', 'Insert only markup you trust or have sanitized'],
  'QX-FOR-KEY-FOCUS': ['warning', 'This {for} keys its rows by their value (`{item}`), so a changed value draws its row again and the {what} in it loses the focus', 'Key the rows by their index: `entries()` in the {for}, the index as the key'],
  'QX-KEY-OUTSIDE-FOR': ['warning', '`key` stands outside the direct child of {for}, where it has no effect', 'Remove it, or move it to the row of {for}'],
  'QX-BIND-TARGET': ['error', '`bind:{what}` has no assignable target, so the value cannot flow back', 'Bind a state variable or a property of one'],
  'QX-BIND-UNKNOWN': ['error', '`bind:{what}` is not a binding Qat knows', 'Use `bind:value`, `bind:checked`, `bind:group` or `bind:files`'],
  'QX-ON-HANDLER': ['error', '`on:{event}` has no handler, so the event does nothing', 'Write `on:{event}={() => …}`'],
  'QX-MODIFIER': ['error', '`|{mod}` is not an event modifier Qat knows', 'Use |prevent, |stop, |self, |once, |capture, |passive, |debounce:<ms>, |throttle:<ms>, |key:<key> or |long:<ms>'],
  // the event layer (9b B3, additions §6.4)
  'QX-MODIFIER-PARAM': ['error', '`|{mod}` has no {what}, and there is no default', 'Write `|{mod}:{example}`'],
  'QX-MODIFIER-VALUE': ['error', '`|{mod}` has a value it cannot use: {why}', 'Give `|{mod}` a value it accepts'],
  'QX-MODIFIER-CONFLICT': ['error', '|debounce and |throttle are both on one handler, and only one can time it', 'Keep one of them'],
  'QX-MODIFIER-PLACE': ['error', '`|{mod}` does not apply to on:{event}{hint}', 'Remove `|{mod}`'],
  'QX-EVENT-FORM': ['error', '`{written}` is not an event name: the modifier stands before the event', 'Write `{fixed}`'],
  'QX-EVENT-GESTURE': ['error', '`on:{name}` is not a gesture Qat knows', 'Use `on:swipe:left`, `on:swipe:right`, `on:swipe:up` or `on:swipe:down`'],
  'QX-EVENT-ALIAS': ['error', 'React’s `{name}` takes no modifiers', 'Write `{replacement}`'],
  'QX-EVENT-FORWARD': ['error', 'This forwarding cannot work: {why}', 'Forward on an element with on:*={props}'],
  'QX-EVENT-SIGNAL': ['error', 'This event signal cannot work: {why}', 'Write it as `let x = on:<event>(target, map)`'],
  'QX-EVENT-UNDEBOUNCED': ['warning', 'This on:{event} handler {what} on every keystroke, and the framework never debounces on its own', 'Add |debounce:<ms>'],
  'QX-EVENT-UNTHROTTLED': ['warning', 'This on:{event} handler {what} on every event, and the framework never throttles on its own', 'Add |throttle:<ms>'],
  'QX-TRANSITION': ['error', '`{name}` is not a transition Qat knows', 'Use `fade`, `slide`, or a transition function in scope'],
  'QX-VIRTUAL-ROW': ['error', 'A {for} over a virtual draws each item as one element, which it places and recycles; this one has {found}', 'Wrap the row in one element: `<div class="row">…</div>` (an {if} goes inside it)'],
  'QX-FOR-NOT-LIST': ['error', '{for} goes over a list, and `{what}` is none', 'For a count write `Array.from({ length: n }, (_, i) => i)`; for a record, `Object.entries(record)`'],
  'QX-FOR-HEAD': ['error', '{for} has a head it cannot read', 'Write `const item of list`, or `const [i, item] of entries(list)`'],
  'QX-CHILDREN-TWICE': ['warning', '`children` is inserted more than once, and children can be inserted once', 'Repeat them with a render prop'],
  // styling (additions §5.1–5.2)
  'QX-CLASS-UNKNOWN': ['error', 'The class `{name}` is defined by no rule here, in the global stylesheets or in Tailwind', 'Define it, or correct the name'],
  'QX-CSS-UNUSED': ['warning', '`{selector}` matches no element of this file, so the build drops it', 'Mark it /* keep */, or wrap it in :global()'],
  'QX-TOKEN-UNKNOWN': ['warning', '`{name}` is declared neither in this file nor in the project’s stylesheets', 'Declare it, give var() a fallback, or correct the name'],
  'QX-UI-FOCUS-REMOVED': ['error', '`{selector}` takes the focus outline away and nothing puts a ring back, so keyboard users lose their place', 'Add `box-shadow: var(--ring)` or an outline to it or to its :focus-visible rule'],
  'QX-VARIANT-UNSTYLED': ['warning', '`class:{name}` has values that no rule styles', 'Add {missing}'],
  // accessibility (additions §6.1)
  'QX-A11Y-ALT': ['error', 'This <img> has no alt text, so a screen reader cannot describe it', 'Add `alt="…"`, or `alt=""` if it is decorative'],
  'QX-A11Y-NAME': ['warning', 'This <{tag}> has no accessible name, so assistive technology announces nothing', 'Give it text content, aria-label, aria-labelledby or title'],
  'QX-A11Y-CLICK': ['warning', '`on:click` on <{tag}> works with a mouse only', 'Use a <button>, or add a role and on:keydown'],
  'QX-A11Y-LABEL': ['warning', 'This <{tag}> has no label, so its purpose is not announced', 'Wrap it in a <label>, point a <label for> at its id, or add aria-label'],
  'QX-A11Y-TABINDEX': ['warning', '`tabindex="{value}"` moves this element out of the document’s tab order', 'Use 0, or -1'],
  // env (Phase 4)
  'QX-ENV-UNKNOWN': ['error', '`import.meta.env.{name}` is defined by no .env file, so it is undefined', 'Define {name} in a .env file, or correct the name'],
  'QX-I18N-MISSING-KEY': ['error', 'The message key \'{key}\' is missing in {where}', 'Add it, or run `qatjs i18n extract`'],
  'QX-TS7-NO-PLUGIN': ['info', 'This project’s TypeScript {version} loads no plugins, so @qatjs/typescript-plugin gives an editor no .qx support', 'Use the Qat language server: `qatjs lsp`, the VS Code extension'],
  'QX-I18N-DEFAULT-DRIFT': ['warning', 'The default text of \'{key}\', "{text}", is not locales/{locale}.json’s "{current}"', 'Change one, or run `qatjs i18n extract --defaults`'],
  'QX-I18N-BARE-TEXT': ['warning', 'Bare text in JSX, \'{text}\', is not translated', 'Write it with t(\'…\') from @qatjs/core/i18n, or mark the element i18n-ignore'],
  'QX-POLICY-UNKNOWN': ['error', 'The permission \'{name}\' is not declared in policy.json{hint}', 'Declare it in policy.json, or correct the name'],
  'QX-ENV-PRIVATE': ['error', '`{name}` is not a PUBLIC_ variable, so it cannot reach the browser', 'Rename it PUBLIC_{name} to expose it'],
  // the .tsx surface (additions §3)
  'QX-CONTROL-PROPS': ['error', '{message}', 'Give the control component the props its form takes'],
  'QX-CONTROL-COMPONENT': ['warning', '<{name}> is the .tsx form of a block', 'In .qx, write the block: {if}, {for}, {switch} or {try}'],
  'QX-CONTROL-ROOT': ['error', '<{name}> stands outside an element, and it compiles to a block in JSX children', 'Put it inside an element'],
  'QX-TSX-TARGET': ['error', '`{name}` from qat is compiled away, so it cannot be used as a value', 'Call it directly: {name}(…)'],
  'QX-TSX-MODIFIERS': ['error', '`withModifiers` lacks its handler or its array of modifier names', 'Write `withModifiers(handler, [\'prevent\', …])`'],
  'QX-STYLE-IMPORT': ['error', 'The component stylesheet `{path}` cannot be read', 'Check the path, and that the file exists'],
  // cross-file (check)
  'QX-EVENT-UNDECLARED': ['error', '<{component}> does not declare the event `{name}`', 'Add `{name}` to its emits<…>()'],
  'QX-BIND-UNDECLARED': ['error', '`bind:{name}` on <{component}> has no `update:{name}` in its emits<…>()', 'Add `update:{name}` to its emits<…>()'],
  'QX-REF-NO-EXPOSE': ['error', '`ref` on <{component}> gets nothing, because the component does not call expose({…})', 'Call expose({…}) in the component'],
  // render modes (additions §6.2.0, §4.2): the server/client boundary
  'QX-ROUTE-MODE': ['error', 'The render mode \'{mode}\' is not one Qat knows', 'Use \'client\', \'server\', \'static\' or \'island\''],
  'QX-SERVER-DOM': ['error', '`{name}` is a browser API, and {where} runs on the server on the {mode} route `{route}`', 'Move it into mount(), effect() or an event handler'],
  'QX-SERVER-INTERACTIVE': ['warning', 'The {mode} route `{route}` resumes {count} in the browser that do nothing there ({components})', 'Render the route with mode: \'island\', which does not run them'],
  'QX-SECRET-TO-SERVER': ['error', '`{path}`: a secret would reach the server', 'Keep it out of the request — or reveal() it, deliberately, where it must go'],
  'QX-SECRET-IN-SEED': ['error', '`{path}`: a secret would be in the resume seed or a trace (a snapshot, report(), a replay)', 'Load what is public; read the secret in the browser'],
  'QX-SECRET-IN-CACHE': ['error', '`{path}`: a secret would be in a cache everyone shares', "Cache it per user (cache: 'user'), or not at all"],
  'QX-SECRET-IN-URL': ['error', '`{path}`: a secret would be in a URL (the history, server logs, the Referer)', 'Keep it in the page; put an id in the URL instead'],
  'QX-SECRET-LOGGED': ['error', '`{path}`: a secret would be logged', 'Log what is around it, not it'],
  'QX-SECRET-IN-STORAGE': ['error', '`{path}`: a secret would be stored in the clear, or released to IndexedDB as cold', "Keep it in a vault store: persist: 'vault'"],
  'QX-SECRET-IN-SYNC': ['error', '`{path}`: a secret would go into a shared document, through the relay', 'Keep it out of shared(); a vault store syncs encrypted'],
  'QX-SECRET-IN-SCENARIO': ['error', '`{path}`: a secret cannot be branched in a scenario', 'Try the change without it'],
  'QX-SECRET-ESCAPES-UNCHECKED': ['warning', '`{path}`: a secret goes where the compiler cannot follow it: {boundary}', 'Reveal it there deliberately, or keep it out (`qatjs check --strict-secrets` makes this an error)'],
  'QX-SECRET-REVEALED': ['info', '`{path}` is revealed here: from here on it is a plain value', 'Make sure where it goes is meant to have it'],
  'QX-SCENARIO-UNTRACKED': ['warning', '`{call}` runs for real, at once, when the scenario `{scenario}` runs it: a scenario records its branch’s writes, not this', 'Move it into a mutate’s commit — `{scenario}.mutate(target, apply, () => …)` — which runs when the scenario is committed'],
  'QX-SCENARIO-STATIC': ['error', '`{file}` imports @qatjs/core/scenario on the static route `{route}`: a static page is built once, and a scenario is a person’s branch of the page', 'Render the route with mode: \'server\' or \'client\''],
  'QX-LIVE-KEY': ['error', 'A live load needs a `key`: it names what the server pushes', "Add one — `key: ['stock', id]` — or load through an api operation, which keys it"],
  'QX-VAULT-IN-SERVER-RENDER': ['error', 'The vault store `{name}` is read by `{reader}` on the server, on the {mode} route `{route}`: the server holds no key, so it renders the store locked', "Show it under {if (vault.status() === 'unlocked')} … {else} a skeleton {/if}: the server renders the skeleton, the browser decrypts"],
  'QX-VAULT-NO-CSP': ['error', 'The app keeps a vault store, and {problem}: a vault is only as safe as the page that opens it', '{fix}'],
  'QX-SYNC-STATIC': ['error', '`{file}` imports @qatjs/core/sync on the static route `{route}`: a static page is built once, and a shared document changes after it', 'Render the route with mode: \'server\' (its pages are seeded from the relay) or \'client\''],
  'QX-SERVER-GLOBAL': ['error', '`{name}` is a module-scope {kind} read on the {mode} route `{route}` (in {reader}), so one user’s state would leak to the others', 'Create it per request: {remedy}'],
  'QX-CACHE-LEAK': ['error', '`{target}` is cached as \'{policy}\', one copy for everyone, and reads `{source}` from `{user}`, a cache: \'user\' load, so one user’s data would be served to all on the {mode} route `{route}`', 'Cache `{target}` per user, or stop reading `{source}`'],
  'QX-RESUME-STRUCTURE': ['warning', '`{name}` (cache: \'user\'{then}) decides a {block} that the server does not render on the {mode} route `{route}`, so the page shifts after resume', 'Decide the branch with data the server renders, or give it a server-rendered default of the same shape'],
  'QX-SEO-CLIENT-ONLY': ['warning', '{what} on the {mode} route `{route}`, so crawlers that do not run JavaScript see {seen}', '{remedy}'],
  'QX-RESUME-LARGE-SEED': ['warning', 'The route `{route}` sends {size} of seeds for resume, more than {max}: {top}', 'Stream what is not needed first (stream: \'deferred\'), send less, or leave per-user data to the browser (cache: \'user\')'],
  'QX-AUDIENCE-LINK': ['error', '`{link}` leads to `{route}`, which only the {only} audience has, from code in the {builds} build{s}, where that route does not exist', 'Show the link only from code the route’s audience reaches, or add the audience to the route'],
  'QX-AUDIENCE-VALUE': ['error', 'This `audience` cannot be read: {why}', 'Write the audience as a literal array of names'],
}

/**
 * Is `code` suppressed at offset `at` of `src`? A `qat-ignore` comment on that line or the line
 * above, naming the code (`QX-A11Y-NAME`) or its lint name (`a11y-name`); several may follow one another.
 */
export function ignoredAt(src: string, at: number, code: string): boolean {
  const lineStart = src.lastIndexOf('\n', at - 1) + 1
  const prevStart = lineStart ? src.lastIndexOf('\n', lineStart - 2) + 1 : 0
  const lineEnd = src.indexOf('\n', at)
  const text = src.slice(prevStart, lineEnd < 0 ? undefined : lineEnd)
  const name = code.replace(/^QX-/i, '').toLowerCase()
  for (const m of text.matchAll(/qat-ignore((?:[\s,]+[\w-]+)+)/g))
    if (m[1].split(/[\s,]+/).some((c) => c.replace(/^QX-/i, '').toLowerCase() === name)) return true
  return false
}

function lineCol(src: string, at: number): [number, number] {
  let line = 1
  let last = -1
  for (let k = 0; k < at && k < src.length; k++)
    if (src.charCodeAt(k) === 10) {
      line++
      last = k
    }
  return [line, at - last]
}

/** `template` with `args` (an unknown {name} stays as written: `{if}` is a block's name), its first letter in capitals */
const holesOf = (template: string, args: Record<string, string>) => template.replace(/\{(\w+)\}/g, (_, k) => (Object.hasOwn(args, k) ? args[k] : '{' + k + '}'))
const fill = (template: string, args: Record<string, string>) => {
  const t = holesOf(template, args)
  return /^[a-z]/.test(t) ? t[0].toUpperCase() + t.slice(1) : t
}

/**
 * An argument that is a phrase of prose (9c B1): its English template and holes, kept so that each
 * locale says it in its own words (messages-az.ts `AZ_PHRASES`; a test holds every phrase to it).
 * @example ctx.error('QX-EVENT-UNDEBOUNCED', a, { event, what: phrase('starts a request') })
 */
export interface Phrase {
  phrase: string
  args: Record<string, string>
}
export const phrase = (template: string, args: Record<string, string> = {}): Phrase => ({ phrase: template, args })

/** a diagnostic's args as text, and its phrases apart */
function textArgs(args: Record<string, string | Phrase>): [Record<string, string>, Record<string, [string, Record<string, string>]> | undefined] {
  const out: Record<string, string> = {}
  let phrases: Record<string, [string, Record<string, string>]> | undefined
  for (const [k, v] of Object.entries(args))
    if (typeof v === 'string') out[k] = v
    else ((out[k] = holesOf(v.phrase, v.args)), ((phrases ??= {})[k] = [v.phrase, v.args]))
  return [out, phrases]
}

export function format(code: string, args: Record<string, string | Phrase>): string {
  const t = DIAGNOSTICS[code]
  if (!t) throw new Error('unknown diagnostic ' + code)
  return fill(t[1], textArgs(args)[0])
}

/**
 * A diagnostic as the editor and the CLI show it (B6): line 1 the code and its one sentence, line 2
 * the fix-its — `→ Action · Action` — in `locale` ('en', 'az'; an unknown one is English). In
 * English a diagnostic's own fix-it titles come first; Azerbaijani has the catalog's fix line.
 * @example render(d, 'az') // 'QX-EVENT-UNDEBOUNCED Bu on:input handler-i hər düymə basılışında …\n→ |debounce:<ms> əlavə edin'
 */
export function render(d: Diagnostic, locale = 'en'): string {
  const t = DIAGNOSTICS[d.code]
  if (!t) return `${d.code} ${d.message}`
  const az = /^az(\b|-|_)/i.test(locale)
  const [message, fix] = az && AZ[d.code] ? AZ[d.code] : [t[1], t[2]]
  // (a phrase in the args, in the locale's own words)
  const args = az && d.phrases ? { ...d.args, ...Object.fromEntries(Object.entries(d.phrases).map(([k, [p, a]]) => [k, holesOf(AZ_PHRASES[p] ?? p, a)])) } : (d.args ?? {})
  const own = az ? [] : [d.fix, ...(d.fixes ?? [])].flatMap((f) => (f ? [fill(f.message, {})] : []))
  return `${d.code} ${d.args ? fill(message, args) : az ? fill(message, args) : d.message}\n→ ${(own.length ? own : [fill(fix, args)]).join(' · ')}`
}

export interface FixSpec {
  message: string
  edits: { start: number; end: number; text: string }[]
}

export function diag(
  code: string,
  src: string,
  file: string,
  start: number,
  end: number,
  given: Record<string, string | Phrase> = {},
  fixes: FixSpec[] = [],
): Diagnostic {
  const [args, phrases] = textArgs(given)
  const [line, col] = lineCol(src, start)
  const [endLine, endCol] = lineCol(src, end)
  const toFix = (f: FixSpec): Fix => ({
    message: f.message,
    edits: f.edits.map((e) => {
      const [l, c] = lineCol(src, e.start)
      const [el, ec] = lineCol(src, e.end)
      return { line: l, col: c, endLine: el, endCol: ec, text: e.text, start: e.start, end: e.end }
    }),
  })
  const d: Diagnostic = { file, line, col, endLine, endCol, code, severity: DIAGNOSTICS[code][0], message: format(code, args), start, end, args }
  if (phrases) d.phrases = phrases
  // (a location in the args is a related location: where a block was opened, the file that declares)
  if (args.line && args.col) d.related = [{ file: args.file ?? file, line: +args.line, col: +args.col, message: args.open ? `${args.open} opened here` : 'decided here' }]
  else if (args.file) d.related = [{ file: args.file, line: 1, col: 1, message: `<${args.component ?? 'component'}> is declared here` }]
  if (fixes.length) {
    d.fix = toFix(fixes[0])
    if (fixes.length > 1) d.fixes = fixes.slice(1).map(toFix)
  }
  return d
}

/** the JSON shape printed by `qatjs check --json` (`action`: the rendered `→` line, what to do) */
export function toJSON(d: Diagnostic) {
  const { file, line, col, code, message, severity, fix } = d
  const action = DIAGNOSTICS[code] ? render(d).split('\n→ ')[1] : undefined
  return { file, line, col, code, severity, message, ...(action ? { action } : {}), ...(fix ? { fix } : {}) }
}
