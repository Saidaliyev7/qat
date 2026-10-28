// @vitest-environment node
// A component's listeners on the document or the window (9c B1): `on:outside` and an event as a
// signal (`on:resize(window, …)`) are set up in the mount phase, which a server render never runs —
// so a server (no `window`, no `document`) renders the component as it is, and the component's code
// does not need to know where it runs.
import { describe, expect, it } from 'vitest'
import { build, serverRender } from './harness'

const PANEL = {
  'a.qx': `export default function A() {
  let open = state(true)
  let wide = on:resize(window, () => innerWidth > 800)
  let online = on:online(window, () => true, on:offline(window, () => false))
  return <section on:outside={() => (open = false)}><h1>Filters</h1>{if (open)}<p>open</p>{/if}<p>{wide ? 'wide' : 'narrow'}{online === false ? ', offline' : ''}</p></section>
}`,
}

describe('listeners on the document and the window, on the server', () => {
  it('no window, no document: the page renders, the signals at their first value', async () => {
    expect(typeof (globalThis as any).window).toBe('undefined')
    expect(typeof (globalThis as any).document).toBe('undefined')
    const { status, html } = await serverRender(build(PANEL).server)
    expect(status).toBe(200)
    expect(html).toContain('<h1>Filters</h1>')
    expect(html).toContain('open')
    expect(html).toContain('narrow')
  })
})
