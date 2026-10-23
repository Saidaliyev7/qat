// The TextMate grammar (syntaxes/qat.tmLanguage.json) on vscode-textmate + vscode-oniguruma, the
// engine VS Code uses. source.tsx, source.css and source.css.scss are the real grammars (VS Code's,
// from tm-grammars), so the injections into TSX scopes are tested as the editor applies them.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import oniguruma from 'vscode-oniguruma'
import textmate from 'vscode-textmate'
import { beforeAll, describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const json = (path: string) => JSON.parse(readFileSync(path, 'utf8'))
const GRAMMARS: Record<string, string> = {
  'source.qat': fileURLToPath(new URL('../syntaxes/qat.tmLanguage.json', import.meta.url)),
  'source.tsx': require.resolve('tm-grammars/grammars/tsx.json'),
  'source.css': require.resolve('tm-grammars/grammars/css.json'),
  'source.css.scss': require.resolve('tm-grammars/grammars/scss.json'),
}

let grammar: textmate.IGrammar

beforeAll(async () => {
  await oniguruma.loadWASM(readFileSync(require.resolve('vscode-oniguruma/release/onig.wasm')).buffer as ArrayBuffer)
  const registry = new textmate.Registry({
    onigLib: Promise.resolve({ createOnigScanner: (p) => new oniguruma.OnigScanner(p), createOnigString: (s) => new oniguruma.OnigString(s) }),
    // (scss also includes source.sassdoc, for doc comments: not needed here)
    loadGrammar: async (scope) => (GRAMMARS[scope] ? json(GRAMMARS[scope]) : null),
  })
  grammar = (await registry.loadGrammar('source.qat'))!
})

interface Token {
  text: string
  scopes: string[]
}

/** tokenize a whole file, line by line, carrying the state like the editor does */
function tokenize(src: string): Token[][] {
  let state = textmate.INITIAL
  return src.split('\n').map((line) => {
    const r = grammar.tokenizeLine(line, state)
    state = r.ruleStack
    return r.tokens.map((t) => ({ text: line.slice(t.startIndex, t.endIndex), scopes: t.scopes }))
  })
}

/** the scopes of the token that is exactly `text` on the line containing `marker` (the n-th such token) */
function scopes(lines: Token[][], src: string, marker: string, text: string, n = 0): string[] {
  const at = src.split('\n').findIndex((l) => l.includes(marker))
  if (at < 0) throw new Error('no line with ' + marker)
  const found = lines[at].filter((t) => t.text.trim() === text)[n]
  if (!found) throw new Error(`no token ${JSON.stringify(text)} on line ${at + 1}: ${JSON.stringify(lines[at].map((t) => t.text))}`)
  return found.scopes
}

/** the innermost scope of a token, and whether its stack contains `outer` */
const last = (s: string[]) => s[s.length - 1]

describe('qat.tmLanguage.json', () => {
  const src = `import Card from './card.qx'

export default function Panel({ items, user }: Props) {
  let open = state(false)
  let total = derived(items.length * 2)
  let res = load(() => fetch('/api'))
  let emit = emits<{ pick: number }>()
  let el
  effect(() => console.log(open))
  watch(total, (now, before) => {})
  mount(() => el.focus())
  unmount(() => {})
  idle(() => {})
  provide(Theme, 'dark')
  let theme = inject(Theme)
  expose({ open })
  send(ref(open), raw(items))
  const text = 'state(1)'
  return <section ref={el} class:open={open} style:color={theme} transition:fade>
    <form on:submit|prevent|stop={() => emit('pick', 1)} on:click|bogus={() => {}}>
      <input bind:value={user.name} />
      <input type="checkbox" bind:checked={open} on:keydown|once|passive|capture|self={() => {}} />
      <Card bind:title={user.name} on:pick={() => {}} />
      <input on:input|debounce:300={() => {}} on:keydown|key:Ctrl+K|prevent={() => {}} />
      <div on:swipe:left={() => {}} on:*={props} />
    </form>
    {if (open && items.length > 0)}
      <p>{total}</p>
    {else if (res.loading)}
      <p>loading</p>
    {else}
      <p>none</p>
    {/if}
    {for (const [i, item] of entries(items))}
      <li key={item.id}>{i}</li>
    {/for}
    {switch (user.role)}
      {case 'admin'}<b>admin</b>
      {case Role.Guest}<i>guest</i>
      {default}<span>user</span>
    {/switch}
    {try}
      <Card title={user.name} />
    {catch (err, retry)}
      <button on:click={retry}>{err.message}</button>
    {/try}
  </section>
}

export function Root({ ok }: { ok: boolean }) {
  return {if (ok)}<p>yes</p>{else}<p>no</p>{/if}
}

<style>
  section { color: red; }
  .open:hover { padding: 4px; }
</style>
`
  let lines: Token[][]
  beforeAll(() => {
    lines = tokenize(src)
  })
  const at = (marker: string, text: string, n = 0) => scopes(lines, src, marker, text, n)

  it('is TSX underneath (source.tsx)', () => {
    expect(at("import Card", 'import')).toEqual(['source.qat', 'meta.import.tsx', 'keyword.control.import.tsx'])
    expect(last(at('export default function Panel', 'function'))).toBe('storage.type.function.tsx')
    expect(last(at("const text = 'state(1)'", 'state(1)'))).toBe('string.quoted.single.tsx')
    expect(at('<section ref', 'section')).toContain('entity.name.tag.tsx')
  })

  describe('macros are support functions', () => {
    const calls: [string, string][] = [
      ['let open = state', 'state'],
      ['let total = derived', 'derived'],
      ['let res = load', 'load'],
      ['let emit = emits', 'emits'],
      ['effect(() =>', 'effect'],
      ['watch(total', 'watch'],
      ['mount(() => el', 'mount'],
      ['unmount(() =>', 'unmount'],
      ['idle(() =>', 'idle'],
      ['provide(Theme', 'provide'],
      ['inject(Theme)', 'inject'],
      ['expose({ open })', 'expose'],
      ['send(ref(open)', 'ref'],
      ['send(ref(open)', 'raw'],
      ['{for (const [i, item]', 'entries'],
    ]
    it.each(calls)('%s → %s', (marker, name) => expect(last(at(marker, name))).toBe('support.function.macro.qat'))

    it('not in strings, not as a plain identifier or member', () => {
      expect(at("const text = 'state(1)'", 'state(1)')).not.toContain('support.function.macro.qat')
      expect(last(at('expose({ open })', 'open'))).not.toBe('support.function.macro.qat')
      expect(last(at('send(ref(open)', 'send'))).toBe('entity.name.function.tsx')
    })
  })

  describe('directives', () => {
    it('on:event with modifiers', () => {
      expect(last(at('<form on:submit', 'on'))).toBe('keyword.other.directive.qat')
      expect(last(at('<form on:submit', ':'))).toBe('punctuation.separator.namespace.qat')
      expect(last(at('<form on:submit', 'submit'))).toBe('entity.other.attribute-name.event.qat')
      expect(last(at('<form on:submit', '|'))).toBe('punctuation.separator.modifier.qat')
      expect(last(at('<form on:submit', 'prevent'))).toBe('storage.modifier.event.qat')
      expect(last(at('<form on:submit', 'stop'))).toBe('storage.modifier.event.qat')
      for (const m of ['once', 'passive', 'capture', 'self']) expect(last(at('on:keydown|once', m))).toBe('storage.modifier.event.qat')
      expect(last(at('on:click|bogus', 'bogus'))).toBe('invalid.illegal.modifier.qat')
      // the value is TSX again
      expect(at('<form on:submit', '=>')).toContain('storage.type.function.arrow.tsx')
      expect(last(at('<Card bind:title', 'pick'))).toBe('entity.other.attribute-name.event.qat')
    })
    it('the event layer: parameterized modifiers, a gesture direction, forwarding (9b B3)', () => {
      expect(last(at('on:input|debounce', 'debounce'))).toBe('storage.modifier.event.qat')
      expect(last(at('on:input|debounce:', '300'))).toBe('constant.numeric.decimal.qat')
      expect(last(at('on:keydown|key', 'key'))).toBe('storage.modifier.event.qat')
      expect(last(at('on:keydown|key:', 'Ctrl+K'))).toBe('constant.other.key.qat')
      expect(last(at('on:keydown|key:Ctrl+K|', 'prevent'))).toBe('storage.modifier.event.qat')
      expect(last(at('<div on:swipe', 'swipe:left'))).toBe('entity.other.attribute-name.event.qat')
      expect(last(at('on:*', '*'))).toBe('entity.other.attribute-name.event.qat')
    })

    it('bind:value|checked|group|files, and a component binding', () => {
      expect(last(at('<input bind:value', 'bind'))).toBe('keyword.other.directive.qat')
      expect(last(at('<input bind:value', 'value'))).toBe('support.constant.binding.qat')
      expect(last(at('bind:checked={open}', 'checked'))).toBe('support.constant.binding.qat')
      expect(last(at('<Card bind:title', 'title'))).toBe('entity.other.attribute-name.binding.qat')
      const more = tokenize('export const A = () => <div><input bind:group={g} /><input bind:files={f} /></div>')[0]
      for (const name of ['group', 'files']) expect(last(more.find((t) => t.text === name)!.scopes)).toBe('support.constant.binding.qat')
    })

    it('class:name, style:prop, transition:name', () => {
      expect(last(at('<section ref', 'class'))).toBe('keyword.other.directive.qat')
      expect(last(at('<section ref', 'open', 0))).toBe('entity.other.attribute-name.class.qat')
      expect(last(at('<section ref', 'style'))).toBe('keyword.other.directive.qat')
      expect(last(at('<section ref', 'color'))).toBe('support.type.property-name.css.qat')
      expect(last(at('<section ref', 'transition'))).toBe('keyword.other.directive.qat')
      expect(last(at('<section ref', 'fade'))).toBe('entity.name.function.transition.qat')
      // a plain attribute stays TSX's
      expect(last(at('<section ref', 'ref'))).toBe('entity.other.attribute-name.tsx')
    })
  })

  describe('blocks', () => {
    it('{if (…)} {else if (…)} {else} {/if}, heads as TypeScript', () => {
      expect(at('{if (open', '{')).toContain('punctuation.section.embedded.begin.qat')
      expect(last(at('{if (open', 'if'))).toBe('keyword.control.conditional.qat')
      expect(at('{if (open', 'if')).toContain('meta.block-tag.qat')
      expect(at('{if (open', 'if')).toContain('meta.jsx.children.tsx')
      expect(last(at('{if (open', 'open'))).toBe('variable.other.readwrite.tsx')
      expect(last(at('{if (open', '&&'))).toBe('keyword.operator.logical.tsx')
      expect(last(at('{if (open', 'length'))).toBe('support.variable.property.tsx')
      expect(last(at('{if (open', '0'))).toBe('constant.numeric.decimal.tsx')
      expect(last(at('{if (open', '}'))).toBe('punctuation.section.embedded.end.qat')
      expect(last(at('{else if', 'else'))).toBe('keyword.control.conditional.qat')
      expect(last(at('{else if', 'if'))).toBe('keyword.control.conditional.qat')
      expect(last(at('{else if', 'loading'))).toBe('variable.other.property.tsx')
      expect(last(at('{else}', 'else'))).toBe('keyword.control.conditional.qat')
      expect(last(at('{/if}', '/'))).toBe('punctuation.definition.block-tag.close.qat')
      expect(last(at('{/if}', 'if'))).toBe('keyword.control.conditional.qat')
      expect(at('{/if}', 'if')).toContain('meta.block-tag.close.qat')
      // the children between the tags are JSX
      expect(at('<p>{total}</p>', 'p')).toContain('entity.name.tag.tsx')
    })

    it('{for (…)} {/for}: the head is a declaration', () => {
      expect(last(at('{for (const', 'for'))).toBe('keyword.control.loop.qat')
      expect(last(at('{for (const', 'const'))).toBe('storage.type.tsx')
      expect(at('{for (const', 'item', 0)).toContain('meta.var.expr.tsx')
      expect(last(at('{for (const', 'of'))).toBe('keyword.operator.expression.of.tsx')
      expect(last(at('{/for}', 'for'))).toBe('keyword.control.loop.qat')
    })

    it('{switch (…)} {case …} {default} {/switch}', () => {
      expect(last(at('{switch (user', 'switch'))).toBe('keyword.control.switch.qat')
      expect(last(at('{switch (user', 'role'))).toBe('variable.other.property.tsx')
      expect(last(at("{case 'admin'}", 'case'))).toBe('keyword.control.switch.qat')
      expect(at("{case 'admin'}", 'admin', 0)).toContain('string.quoted.single.tsx')
      expect(last(at('{case Role.Guest}', 'Guest'))).toBe('variable.other.property.tsx')
      expect(last(at('{default}', 'default'))).toBe('keyword.control.switch.qat')
      expect(last(at('{/switch}', 'switch'))).toBe('keyword.control.switch.qat')
    })

    it('{try} {catch (err, retry)} {/try}', () => {
      expect(last(at('{try}', 'try'))).toBe('keyword.control.trycatch.qat')
      expect(last(at('{catch (err', 'catch'))).toBe('keyword.control.trycatch.qat')
      expect(last(at('{catch (err', 'err'))).toBe('variable.parameter.qat')
      expect(last(at('{catch (err', 'retry'))).toBe('variable.parameter.qat')
      expect(last(at('{/try}', 'try'))).toBe('keyword.control.trycatch.qat')
      expect(last(tokenize('export const A = () => <div>{try}<b />{catch}<i />{/try}</div>')[0].find((t) => t.text === 'catch')!.scopes)).toBe('keyword.control.trycatch.qat')
    })

    it('a block as the component root: its content is JSX', () => {
      expect(last(at('return {if (ok)}', 'if', 0))).toBe('keyword.control.conditional.qat')
      expect(last(at('return {if (ok)}', 'ok'))).toBe('variable.other.readwrite.tsx')
      expect(last(at('return {if (ok)}', 'else'))).toBe('keyword.control.conditional.qat')
      expect(at('return {if (ok)}', '/')).toContain('meta.block-tag.close.qat')
      expect(last(at('return {if (ok)}', 'p', 0))).toBe('entity.name.tag.tsx')
      expect(at('return {if (ok)}', 'yes')).toContain('meta.block.children.qat')
      // nested, over several lines, then script code again
      const nested = tokenize(
        [
          'export function N() {',
          '  return {for (const x of xs)}',
          '    {if (x.ok)}<b>{x.name}</b>{/if}',
          '  {/for}',
          '}',
          'export const after = load(() => 1)',
        ].join('\n'),
      )
      const find = (line: number, text: string) => nested[line].find((t) => t.text === text)!.scopes
      expect(last(find(1, 'for'))).toBe('keyword.control.loop.qat')
      expect(last(find(2, 'b'))).toBe('entity.name.tag.tsx')
      expect(find(2, 'name')).toContain('meta.embedded.expression.tsx')
      expect(last(find(3, 'for'))).toBe('keyword.control.loop.qat')
      expect(find(3, 'for')).toContain('meta.block-tag.close.qat')
      expect(find(5, 'export')).not.toContain('meta.block.children.qat')
      expect(last(find(5, 'load'))).toBe('support.function.macro.qat')
    })

    it('macros in JSX expressions and block heads', () => {
      const [line] = tokenize('export const A = () => <div on:click={() => untrack(() => 1)}>{if (watch)}<p>{raw(list)}</p>{/if}</div>')
      expect(last(line.find((t) => t.text === 'untrack')!.scopes)).toBe('support.function.macro.qat')
      expect(last(line.find((t) => t.text === 'raw')!.scopes)).toBe('support.function.macro.qat')
      // a plain identifier with a macro's name is not a call
      expect(last(line.find((t) => t.text === 'watch')!.scopes)).toBe('variable.other.readwrite.tsx')
    })

    it('ordinary TSX braces are untouched', () => {
      const [line] = tokenize('function f(a) { if (a) { return { case: 1 } } }')
      expect(line.some((t) => t.scopes.some((s) => s !== 'source.qat' && s.endsWith('.qat')))).toBe(false)
      const [child] = tokenize('export const A = () => <p>{cond ? a : b}</p>')
      expect(child.find((t) => t.text === '{')!.scopes).toContain('punctuation.section.embedded.begin.tsx')
    })
  })

  describe('<style>', () => {
    it('is CSS (source.css)', () => {
      expect(last(at('<style>', 'style'))).toBe('entity.name.tag.style.qat')
      expect(at('<style>', '<')).toContain('meta.embedded.block.style.qat')
      expect(at('section { color', 'section')).toEqual(['source.qat', 'meta.embedded.block.style.qat', 'source.css', 'meta.selector.css', 'entity.name.tag.css'])
      expect(last(at('section { color', 'color'))).toBe('support.type.property-name.css')
      expect(last(at('.open:hover', 'hover'))).toBe('entity.other.attribute-name.pseudo-class.css')
      expect(last(at('</style>', 'style'))).toBe('entity.name.tag.style.qat')
      // and TSX again after it
      const after = tokenize('<style>\n  a { color: red }\n</style>\nexport const x = 1')
      expect(last(after[3][0].scopes)).toBe('keyword.control.export.tsx')
    })

    it('lang="scss" is SCSS (source.css.scss)', () => {
      const scss = tokenize(`<style lang="scss">\n  $gap: 4px;\n  .card { .title { margin: $gap; } }\n</style>`)
      expect(scss[0].find((t) => t.text === 'lang')!.scopes).toContain('entity.other.attribute-name.qat')
      expect(scss[0].find((t) => t.text === '"scss"')!.scopes).toContain('string.quoted.qat')
      const gap = scss[1].find((t) => t.text.includes('gap'))!.scopes
      expect(gap).toContain('source.css.scss')
      expect(gap).toContain('variable.scss')
      expect(scss[2].find((t) => t.text === 'title')!.scopes).toContain('source.css.scss')
    })

    it('lang="postcss" (and no lang) stays CSS', () => {
      const css = tokenize(`<style lang="postcss">\n  a { color: red }\n</style>`)
      expect(css[1].find((t) => t.text === 'a')!.scopes).toContain('source.css')
      expect(css[1].find((t) => t.text === 'a')!.scopes).not.toContain('source.css.scss')
    })
  })
})
