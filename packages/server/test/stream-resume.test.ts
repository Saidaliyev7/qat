// @vitest-environment happy-dom
// A streamed load in the browser (DESIGN.md §4): its skeleton is claimed at once, and the signal is
// filled when its <script type="qat/data"> chunk arrives — no request of its own.
import { describe, expect, it } from 'vitest'
import { build, resume, serverRender, tick } from './harness'

describe('streamed data in the browser', () => {
  it('a streamed load: its skeleton is claimed, then its chunk fills the signal when it arrives', async () => {
    const f = build({
      'a.qx': `export default function A() {
        let user = load(() => new Promise((r) => setTimeout(() => r({ name: 'Ada' }), 30)))
        return <p>{if (user.loading)}<i>loading</i>{else}<b>{user.data.name}</b>{/if}</p>
      }`,
    })
    const { html } = await serverRender(f.server)
    const [first, chunk] = [html.slice(0, html.indexOf('<script type="qat/data"')), /<script type="qat\/data"[^>]*>.*?<\/script>/.exec(html)![0]]
    expect(first).toContain('<i>loading</i>')
    // the page as the browser has it before the chunk arrives
    // (the document is still loading while the stream is open)
    const { root } = await resume(first + '</body></html>', f.client, () => Object.defineProperty(document, 'readyState', { value: 'loading', configurable: true }))
    const i = root.querySelector('i')
    expect(i!.textContent).toBe('loading')
    await tick(20)
    expect(root.querySelector('i')).toBe(i) // still waiting: no request of its own
    // the chunk as the parser appends it (the browser reports it to resume's MutationObserver;
    // happy-dom does not, so the end of the page is signalled here as well)
    document.body.insertAdjacentHTML('beforeend', chunk)
    document.dispatchEvent(new Event('DOMContentLoaded'))
    await tick(10)
    expect(root.querySelector('b')!.textContent).toBe('Ada')
    delete (document as any).readyState
  })

})
