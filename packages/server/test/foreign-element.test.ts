// @vitest-environment happy-dom
// A custom element defined before the page resumes renders its own children (a federation
// remote's React or Angular widget, defined by the boot): they are not the server's and are never
// claimed — and the server nodes after it are still claimed (they used to wait behind them).
import { afterEach, describe, expect, it } from 'vitest'
import { build, nodes, resume, serverRender, tick } from './harness'

afterEach(() => {
  document.head.innerHTML = ''
  document.body.innerHTML = ''
})

describe('resume next to a foreign custom element', () => {
  it('claims what follows an upgraded element whose children are its own', async () => {
    const f = build({
      'a.qx': `export default function A() { let stars = state(4); return <section><foreign-rating value={stars} on:rate={(e) => (stars = e.detail)} /><p class="stars">Rated {stars} of 5</p></section> }`,
    })
    const { html } = await serverRender(f.server)
    expect(html).toContain('<foreign-rating value="4"></foreign-rating><p class="stars">Rated <!--[--><!--,-->4<!--]--><!----> of 5</p>')
    let before: Node[] = []
    const { root } = await resume(html, f.client, () => {
      // (the boot defines it before the app's modules run: it renders at once)
      if (!customElements.get('foreign-rating'))
        customElements.define(
          'foreign-rating',
          class extends HTMLElement {
            connectedCallback() {
              this.innerHTML = '<button>1</button><button>2</button>'
              this.querySelectorAll('button').forEach((b, i) => b.addEventListener('click', () => this.dispatchEvent(new CustomEvent('rate', { detail: i + 1 }))))
            }
          },
        )
      before = nodes(document.getElementById('app')!)
    })
    await tick(10)
    expect(nodes(root).filter((n) => !before.includes(n))).toEqual([])
    ;(root.querySelectorAll('foreign-rating button')[1] as HTMLElement).click()
    expect(root.querySelector('.stars')!.textContent).toBe('Rated 2 of 5')
  })
})
