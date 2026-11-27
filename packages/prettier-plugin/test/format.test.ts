// What the plugin does to each piece of .qx syntax, and how it fits into Prettier.
import * as prettier from 'prettier'
import { describe, expect, it } from 'vitest'
import plugin, { formatQx } from '../src'
import { compiled, errors, format, shape } from './helpers'

const component = (jsx: string) => `export default function A() {\n  return (\n${jsx}\n  );\n}\n`

describe('blocks', () => {
  it('indent their content one level, each tag on its own line', async () => {
    expect(await format(`export default function A() { return <p>{if (a)}<b/>{else if (b)}<i/>{else}<u/>{/if}</p> }`)).toBe(
      component('    <p>\n      {if (a)}\n        <b />\n      {else if (b)}\n        <i />\n      {else}\n        <u />\n      {/if}\n    </p>'),
    )
  })
  it('stay on one line around short text', async () => {
    expect(await format(`export default function A() { return <p>{n} item{if (n !== 1)}s{/if}</p> }`)).toBe(
      'export default function A() {\n  return (\n    <p>\n      {n} item{if (n !== 1)}s{/if}\n    </p>\n  );\n}\n',
    )
  })
  it('format their heads with Prettier', async () => {
    const out = await format(`export default function A() { return <ul>{for (const [i,x] of entries(list.filter(x=>x.ok)))}<li>{i}</li>{/for}{switch (k)}{case 'a'}A{/switch}</ul> }`)
    expect(out).toContain('{for (const [i, x] of entries(list.filter((x) => x.ok)))}')
    expect(out).toContain('{case "a"}A')
  })
  it('cases are indented inside the switch, their content inside the case', async () => {
    expect(await format(`export default function A() { return <p>{switch (k)}{case 1}<b/>{default}<i/>{/switch}</p> }`)).toBe(
      component('    <p>\n      {switch (k)}\n        {case 1}\n          <b />\n        {default}\n          <i />\n      {/switch}\n    </p>'),
    )
  })
  it('try/catch keeps its bindings', async () => {
    const out = await format(`export default function A() { return <div>{try}<B/>{catch (e,retry)}<p>{e.message}</p>{/try}</div> }`)
    expect(out).toContain('      {try}\n        <B />\n      {catch (e, retry)}\n        <p>{e.message}</p>\n      {/try}\n')
  })
  it('a block as the result stays in parentheses', async () => {
    expect(await format(`export default function A() { return {if (x)}<B/>{/if} }`)).toBe(component('    {if (x)}\n      <B />\n    {/if}'))
  })
  it('separators are dedented with tabs too', async () => {
    const out = await format(`export default function A() { return <p>{if (a)}<b/>{else}<i/>{/if}</p> }`, { useTabs: true })
    expect(out).toContain('\t\t\t{if (a)}\n\t\t\t\t<b />\n\t\t\t{else}\n\t\t\t\t<i />\n\t\t\t{/if}\n')
  })
})

describe('adjacent roots', () => {
  it('are one per line, without a wrapper', async () => {
    expect(await format(`export default function A() { return <h1>a</h1> <p>b</p> }`)).toBe(component('    <h1>a</h1>\n    <p>b</p>'))
  })
  it('keep parentheses of their own where they need them', async () => {
    const out = await format(`export default function A() { return <C a={(<b/> <i/>)} /> }`)
    expect(out).toContain('a={(\n        <b />\n        <i />\n      )}')
  })
})

describe('directives', () => {
  it('names and modifiers survive unchanged', async () => {
    const attrs = 'on:click|prevent|stop={go} bind:value={v} class:is-on={a} style:color={c} ref={el} transition:fade'
    const out = await format(`export default function A() { return <input ${attrs} /> }`, { printWidth: 200 })
    expect(out).toContain(`<input ${attrs} />`)
  })
  it('the event layer survives unchanged: on:*, a gesture’s second colon, parameters, an event as a signal (9b B3)', async () => {
    const attrs = 'on:*={props} on:swipe:left|once={go} on:input|debounce:300={go} on:keydown|key:Ctrl+K={go}'
    const out = await format(`export default function A(props) { let y = on:scroll|throttle:100(window, map); return <input ${attrs} /> }`, { printWidth: 200 })
    expect(out).toContain(`<input ${attrs} />`)
    expect(out).toContain('let y = on:scroll|throttle:100(window, map);')
  })
  it('one per line when the tag is too long', async () => {
    const out = await format(`export default function A() { return <form on:submit|prevent={send} on:keydown|stop|once={(e) => handle(e)} class:busy={busy} /> }`)
    expect(out).toContain('    <form\n      on:submit|prevent={send}\n      on:keydown|stop|once={(e) => handle(e)}\n      class:busy={busy}\n    />')
  })
})

describe('<style>', () => {
  it('goes through the CSS printer and stays at the end', async () => {
    const out = await format(`export default function A() { return <p class="a" /> }\n<style>\n.a{color:red}\n:global(body){margin:0}\n</style>`)
    expect(out).toBe('export default function A() {\n  return <p class="a" />;\n}\n<style>\n.a {\n  color: red;\n}\n:global(body) {\n  margin: 0;\n}\n</style>\n')
  })
  it('keeps lang="scss" and uses the SCSS printer', async () => {
    const out = await format(`export default function A() { return <p class="a" /> }\n\n<style  lang="scss" >\n$c: red;\n.a{ &:hover{color:$c} }\n</style>\n`)
    expect(out).toContain('\n\n<style lang="scss">\n$c: red;\n.a {\n  &:hover {\n    color: $c;\n  }\n}\n</style>\n')
  })
})

describe('<style> languages', () => {
  it('lang="sass" (indented syntax, no Prettier printer) is kept as written', async () => {
    const style = '<style lang="sass">\n.a\n  color: red\n</style>\n'
    expect(await format(`export default function A() { return <p class="a" /> }\n\n${style}`)).toBe('export default function A() {\n  return <p class="a" />;\n}\n\n' + style)
  })
  it('lang="less" uses the Less printer', async () => {
    const out = await format(`export default function A() { return <p class="a" /> }\n<style lang="less">\n@c: red;\n.a{color:@c}\n</style>\n`)
    expect(out).toContain('<style lang="less">\n@c: red;\n.a {\n  color: @c;\n}\n</style>\n')
  })
})

describe('Prettier integration', () => {
  it('is picked for .qx files and as parser "qx"', async () => {
    const src = 'export default function A() { return <p>{if (a)}x{/if}</p> }'
    expect(await prettier.format(src, { parser: 'qx', plugins: [plugin] })).toBe(await format(src))
    expect((await prettier.getFileInfo('card.qx', { plugins: [plugin] })).inferredParser).toBe('qx')
  })
  it('uses the options for the embedded TypeScript', async () => {
    const out = await format(`export default function A() { let s = state("x"); return <p class="a">{if (s === "y")}y{/if}</p> }`, { semi: false, singleQuote: true, jsxSingleQuote: true })
    expect(out).toBe("export default function A() {\n  let s = state('x')\n  return (\n    <p class='a'>\n      {if (s === 'y')}y{/if}\n    </p>\n  )\n}\n")
  })
  it('reports .qx syntax errors with their location', async () => {
    const err = await format('export default function A() {\n  return <p>{if (a)}x</p>\n}\n').catch((e) => e)
    expect(err).toBeInstanceOf(SyntaxError)
    expect(err.message).toContain('QX-BLOCK-UNCLOSED')
    expect(err.loc.start).toEqual({ line: 2, column: 13 })
  })
  it('CRLF in, CRLF out', async () => {
    const out = await format('export default function A() {\r\n  return <p>{if (a)}<b/>{/if}</p>\r\n}\r\n', { endOfLine: 'crlf' })
    expect(out).toBe(component('    <p>\n      {if (a)}\n        <b />\n      {/if}\n    </p>').replace(/\n/g, '\r\n'))
  })
  it('formatQx is the same transform without Prettier\'s file handling', async () => {
    const src = 'export default function A() { return <p on:click|self={f}>{for (const x of xs)}<i>{x}</i>{/for}</p> }'
    expect(await formatQx(src)).toBe(await format(src))
  })
  it('the text of a <pre> and of a <textarea> is kept as written: there the spaces are the content (D345)', async () => {
    const src = 'export default function A() {\n  return (\n    <div>\n      <pre>  keep   spaces\n  here</pre>\n      <textarea aria-label="t">  ta   x  </textarea>\n      <p>a   b</p>\n    </div>\n  )\n}\n'
    const out = await format(src)
    expect(out).toContain('<pre>  keep   spaces\n  here</pre>')
    expect(out).toContain('<textarea aria-label="t">  ta   x  </textarea>')
    expect(out).toContain('<p>a b</p>') // (elsewhere a run of spaces is one, as HTML shows it)
    expect(await format(out)).toBe(out)
    // (under an opening tag Prettier breaks, the text still stands directly between the tags)
    const long = await format('export default function A() { return <pre class="language-js a-long-class-name another-long-class-name" data-something="a long value to break the line" title="t">  first\n    second</pre> }')
    expect(long).toContain('>  first\n    second</pre>')
    expect(await format(long)).toBe(long)
  })
})

describe('an expression among a component’s roots (D350, D351)', () => {
  // (the formatter wrote the roots as JavaScript's comma expression — `return ((<h1>t</h1>), a)` —
  // whose value is its last part: the formatted component rendered another page)
  const cases = {
    'after a root': `export default function A({ a }) {\n  return (\n    <h1>t</h1>\n    {a}\n  )\n}\n`,
    'between roots, with a comment in braces and a block': `export default function List({ title, items }) {\n  let count = derived(items.length)\n  return (\n    <h1>{title}</h1>\n    {/* the count, then the list */}\n    {count}\n    {for (const x of items)}\n      <p key={x.id}>{x.name}</p>\n    {/for}\n  )\n}\n`,
    'before the first root': `export default function Layout({ children }) {\n  return (\n    {children}\n    <footer>f</footer>\n  )\n}\n`,
    'an arrow that is its roots': `export const Layout = ({ children, title }) => (\n  {title}\n  <main>{children}</main>\n)\n`,
  }
  for (const [name, src] of Object.entries(cases))
    it(name + ': the same program, the same text again', async () => {
      const out = await format(src, { semi: false, singleQuote: true })
      expect(errors(out)).toEqual([])
      expect(shape(compiled(out).code)).toEqual(shape(compiled(src).code))
      expect(await format(out, { semi: false, singleQuote: true })).toBe(out)
    })
  it('written as it was: each root on its line, the braces kept', async () => {
    expect(await format(cases['after a root'], { semi: false })).toBe(cases['after a root'])
    expect(await format(cases['before the first root'], { semi: false })).toBe(cases['before the first root'])
    expect(await format(cases['between roots, with a comment in braces and a block'], { semi: false })).toBe(cases['between roots, with a comment in braces and a block'])
  })
})
