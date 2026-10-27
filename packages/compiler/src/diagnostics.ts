/** Diagnostics: one registry of codes, messages and severities (SPEC §10). */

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
  /** 0-based offsets */
  start: number
  end: number
}

/** code → [severity, message template with {placeholders}] */
export const DIAGNOSTICS: Record<string, [Severity, string]> = {
  // structure (scanner)
  'QX-BLOCK-UNCLOSED': ['error', '{{kind}} is never closed; add {close}'],
  'QX-BLOCK-MISMATCH': ['error', '{close} closes {open} opened at {line}:{col}; expected {expected}'],
  'QX-BLOCK-STRAY': ['error', '{tag} must be inside {block}'],
  'QX-BLOCK-SYNTAX': ['error', 'malformed {tag}: expected {expected}'],
  'QX-BLOCK-ATTR': ['error', 'blocks are only allowed in JSX children, not in attribute position'],
  'QX-STYLE-UNCLOSED': ['error', '<style> is never closed; add </style>'],
  'QX-STYLE-DUPLICATE': ['error', 'only one top-level <style> is allowed per file'],
  'QX-PARSE': ['error', '{message}'],
  'QX-ENTRY-IMPORT': ['error', '`{entry}` is imported automatically in .qx files (from the syntax you use); remove this import'],
  // TypeScript
  'QX-TS-UNSUPPORTED': ['error', '{what} is not supported in .qx files; move it to a .ts module'],
  // macros
  'QX-REDECLARED': ['error', '`{name}` is declared twice in this scope: JavaScript refuses the second (rename one)'],
  'QX-RESERVED': ['error', '`{name}` is a reserved Qat name and cannot be {how} in .qx files'],
  'QX-NOT-AVAILABLE': ['error', '`{name}` is not available yet'],
  'QX-MACRO-DECL': ['error', '`{name}(…)` must initialize a variable: `let x = {name}(…)`'],
  'QX-MACRO-PLACEMENT': ['error', '`{name}` is only allowed {where}'],
  'QX-MACRO-ARGS': ['error', '`{name}` expects {expected}'],
  'QX-DERIVED-ASSIGN': ['error', '`{name}` is derived and cannot be assigned; change the state it derives from'],
  'QX-DERIVED-IMPURE': ['error', 'derived values must not have side effects ({what}); use effect() for side effects'],
  'QX-ARROW-SOURCE': ['error', '`{name}(() => …)` {what}: in .qx `{name}` takes the expression itself, as in `{example}`, and the compiler makes the getter'],
  'QX-PROP-ASSIGN': ['error', 'props are read-only; `{name}` is a prop. Copy it into state: `let x = state({name})`'],
  'QX-ASYNC-SETUP': ['error', 'component setup cannot be async; load data with `let x = load(() => …)`'],
  'QX-REF-TARGET': ['error', '`ref({name})` needs a state or derived variable'],
  'QX-EMIT-UNDECLARED': ['error', 'event `{name}` is not declared in emits<…>()'],
  'QX-EMIT-NO-EMITS': ['error', '`emit` is only available after `let emit = emits<…>()`'],
  // lints
  'QX-REACTIVE-ARG': [
    'warning',
    '`{name}` is passed by value (its current value, read once). To let `{callee}` read it later, pass `ref({name})` or `() => {name}`',
  ],
  'QX-PROXY-ESCAPE': [
    'warning',
    '`{name}` is deep state (a proxy) passed to `{callee}` from `{source}`; pass `raw({name})` or declare it with shallow()',
  ],
  // JSX
  'QX-REACT-ATTR': ['error', '`{name}` is React syntax; in Qat write `{replacement}`'],
  'QX-FRAGMENT': ['error', 'fragments are not needed in Qat: return several elements directly'],
  'QX-ADJACENT-ROOTS': ['error', 'separate adjacent root elements with a space or line break'],
  'QX-SPREAD-ELEMENT': ['error', 'spreading attributes onto an element is not supported; set them one by one'],
  'QX-HTML': ['warning', '`innerHTML` inserts markup as it is, unescaped — the one way to insert HTML: only for markup you trust or have sanitized'],
  'QX-KEY-OUTSIDE-FOR': ['warning', '`key` only has an effect on the direct child of {for}'],
  'QX-BIND-TARGET': ['error', 'bind:{what} needs an assignable target (a state variable or a property of one)'],
  'QX-BIND-UNKNOWN': ['error', 'unknown binding `bind:{what}`; use bind:value, bind:checked, bind:group or bind:files'],
  'QX-ON-HANDLER': ['error', 'on:{event} needs a handler: on:{event}={() => …}'],
  'QX-MODIFIER': ['error', 'unknown event modifier `|{mod}`; use |prevent |stop |self |once |capture |passive, or |debounce:<ms> |throttle:<ms> |key:<key> |long:<ms>'],
  // the event layer (9b B3, additions §6.4)
  'QX-MODIFIER-PARAM': ['error', '`|{mod}` needs {what}, written after a colon: `|{mod}:{example}` (there is no default)'],
  'QX-MODIFIER-VALUE': ['error', '`|{mod}`: {why}'],
  'QX-MODIFIER-CONFLICT': ['error', '|debounce and |throttle on one handler: keep one'],
  'QX-MODIFIER-PLACE': ['error', '`|{mod}` does not apply to on:{event}{hint}'],
  'QX-EVENT-FORM': ['error', '`{written}` is not an event: a modifier goes after the event, `{fixed}`'],
  'QX-EVENT-GESTURE': ['error', '`on:{name}` is not a gesture; use on:swipe:left, on:swipe:right, on:swipe:up or on:swipe:down'],
  'QX-EVENT-ALIAS': ['error', 'React\'s `{name}` takes no modifiers: write `{replacement}`'],
  'QX-EVENT-FORWARD': ['error', '{why}'],
  'QX-EVENT-SIGNAL': ['error', '{why}'],
  'QX-EVENT-UNDEBOUNCED': ['warning', 'this on:{event} handler {what} on every keystroke: add |debounce:<ms> (the framework never debounces on its own)'],
  'QX-EVENT-UNTHROTTLED': ['warning', 'this on:{event} handler {what} on every event: add |throttle:<ms> (the framework never throttles on its own)'],
  'QX-TRANSITION': ['error', 'unknown transition `{name}`; use fade, slide or a transition function in scope'],
  'QX-FOR-HEAD': ['error', '{for} needs `const item of list` or `const [i, item] of entries(list)`'],
  'QX-CHILDREN-TWICE': ['warning', '`children` is inserted more than once; children can be inserted once — use a render prop to repeat'],
  // styling (additions §5.1–5.2)
  'QX-CLASS-UNKNOWN': ['error', 'unknown class `{name}`: no rule in this file, the global stylesheets or Tailwind defines it'],
  'QX-CSS-UNUSED': ['warning', '`{selector}` matches no element of this file and will be dropped; mark it /* keep */ or use :global() to keep it'],
  'QX-TOKEN-UNKNOWN': ['warning', '`{name}` is not declared in this file or the project\'s stylesheets'],
  'QX-UI-FOCUS-REMOVED': ['error', '`{selector}` takes the focus outline away and nothing puts a ring back: add `box-shadow: var(--ring)` (or an outline) to it or to its :focus-visible rule'],
  'QX-VARIANT-UNSTYLED': ['warning', 'class:{name} has values no rule styles: add {missing}'],
  // accessibility (additions §6.1)
  'QX-A11Y-ALT': ['error', '<img> needs an `alt` text (alt="" if the image is decorative)'],
  'QX-A11Y-NAME': ['warning', '<{tag}> has no accessible name: give it text content, aria-label, aria-labelledby or title'],
  'QX-A11Y-CLICK': ['warning', 'on:click on <{tag}> works with a mouse only: add a role and a keyboard handler (on:keydown), or use a <button>'],
  'QX-A11Y-LABEL': ['warning', '<{tag}> has no label: wrap it in a <label>, point a <label for> at its id, or add aria-label'],
  'QX-A11Y-TABINDEX': ['warning', 'tabindex="{value}" changes the tab order away from the document order; use 0 (or -1)'],
  // env (Phase 4)
  'QX-ENV-UNKNOWN': ['error', '`import.meta.env.{name}` is not defined by any .env file'],
  'QX-I18N-MISSING-KEY': ['error', "the message key '{key}' is missing in {where}"],
  'QX-TS7-NO-PLUGIN': ['info', "tsconfig.json configures @qat/typescript-plugin, and this project's TypeScript is {version}: TypeScript 7's native server loads no plugins, so an editor gets no .qx support from it — use the Qat language server (`qat lsp`, the VS Code extension), which does not depend on it"],
  'QX-I18N-DEFAULT-DRIFT': ['warning', "the default text of '{key}', \"{text}\", is not locales/{locale}.json's: \"{current}\" — change one, or run `qat i18n extract --defaults` to write the defaults into the catalog"],
  'QX-I18N-BARE-TEXT': ['warning', "bare text in JSX, '{text}': write it with t('…') from qat/i18n, or mark the element i18n-ignore"],
  'QX-POLICY-UNKNOWN': ['error', "the permission '{name}' is not declared in policy.json{hint}"],
  'QX-ENV-PRIVATE': ['error', '`{name}` is not a PUBLIC_ variable: it cannot reach the browser (rename it PUBLIC_{name} to expose it)'],
  // the .tsx surface (additions §3)
  'QX-CONTROL-PROPS': ['error', '{message}'],
  'QX-CONTROL-COMPONENT': ['warning', '<{name}> is the .tsx form; in .qx write the block ({if}, {for}, {switch}, {try})'],
  'QX-CONTROL-ROOT': ['error', '<{name}> must be a child of an element (it compiles to a block in JSX children)'],
  'QX-TSX-TARGET': ['error', '`{name}` from qat is compiled away: call it directly ({name}(…)) instead of using it as a value'],
  'QX-TSX-MODIFIERS': ['error', 'withModifiers(handler, [\'prevent\', …]) needs a handler and an array of modifier names'],
  'QX-STYLE-IMPORT': ['error', 'cannot read the component stylesheet `{path}`'],
  // cross-file (check)
  'QX-EVENT-UNDECLARED': ['error', '<{component}> does not declare the event `{name}` (in {file}); add it to emits<…>()'],
  'QX-BIND-UNDECLARED': ['error', 'bind:{name} on <{component}> needs `update:{name}` in its emits<…>() (in {file})'],
  'QX-REF-NO-EXPOSE': ['error', 'ref on <{component}> needs the component to call expose({…}) (in {file})'],
  // render modes (additions §6.2.0, §4.2): the server/client boundary
  'QX-ROUTE-MODE': ['error', "unknown render mode '{mode}': use 'client', 'server', 'static' or 'island'"],
  'QX-SERVER-DOM': ['error', '`{name}` is a browser API, and {where} runs on the server on the {mode} route `{route}`: move it into mount(), effect() or an event handler'],
  'QX-SERVER-INTERACTIVE': [
    'warning',
    "the {mode} route `{route}` resumes {count} in the browser that do nothing there ({components}): as mode: 'island' it would not run them",
  ],
  'QX-SERVER-GLOBAL': [
    'error',
    '`{name}` is a module-scope {kind} read on the {mode} route `{route}` (in {reader}): a server shares one module between all requests, so its state would leak between users. Create it per request: {remedy}',
  ],
  'QX-CACHE-LEAK': [
    'error',
    "`{target}` is cached as '{policy}' (one copy for everyone), and it reads `{source}`, which comes from `{user}`, a cache: 'user' load: one user's data would be served to all ({mode} route `{route}`). Cache `{target}` per user, or stop reading it",
  ],
  'QX-RESUME-STRUCTURE': [
    'warning',
    "`{name}` (cache: 'user'{then}) decides the {block} at {line}:{col}, and the server does not render its value on the {mode} route `{route}`: that branch is built in the browser after resume — the page shifts, and the branch is not in the HTML. Decide the branch with data the server renders, or give it a server-rendered default of the same shape",
  ],
  'QX-SEO-CLIENT-ONLY': ['warning', '{what} on the {mode} route `{route}`: crawlers that do not run JavaScript see {seen} instead. {remedy}'],
  'QX-RESUME-LARGE-SEED': [
    'warning',
    "the route `{route}` sends {size} of seeds for resume (more than {max}): {top}. Stream what is not needed first (`stream: 'deferred'`), send less (chunk or page the data), or leave per-user data to the browser (`cache: 'user'`). A load that is already resolved at render time is seeded, not streamed, even with `stream: 'deferred'`: only data still pending when the page is written streams (a database or network call, not a value in memory)",
  ],
  'QX-AUDIENCE-LINK': [
    'error',
    "`{link}` leads to `{route}`, a route only the {only} audience has (page(…, { audience })), and this file is part of the {builds} build{s}, where that route does not exist. Show the link only from code the route's audience reaches, or add the audience to the route",
  ],
  'QX-AUDIENCE-VALUE': ['error', 'this `audience` cannot be read: {why}'],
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

export function format(code: string, args: Record<string, string>): string {
  const t = DIAGNOSTICS[code]
  if (!t) throw new Error('unknown diagnostic ' + code)
  return t[1].replace(/\{(\w+)\}/g, (_, k) => (k in args ? args[k] : '{' + k + '}'))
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
  args: Record<string, string> = {},
  fixes: FixSpec[] = [],
): Diagnostic {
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
  const d: Diagnostic = { file, line, col, endLine, endCol, code, severity: DIAGNOSTICS[code][0], message: format(code, args), start, end }
  if (fixes.length) {
    d.fix = toFix(fixes[0])
    if (fixes.length > 1) d.fixes = fixes.slice(1).map(toFix)
  }
  return d
}

/** the JSON shape printed by `qat check --json` */
export function toJSON(d: Diagnostic) {
  const { file, line, col, code, message, severity, fix } = d
  return fix ? { file, line, col, code, severity, message, fix } : { file, line, col, code, severity, message }
}
