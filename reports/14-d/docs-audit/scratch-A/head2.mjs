// docs/head.md second example (doc.qx), alone in a fresh document; plus the unmount-restore claim
import { load, resolveSpec } from './run.mjs'
const { signal, render, component, branch } = await import(resolveSpec('qat'))
document.head.innerHTML = '<title>Docs</title>'
const doc = await load(`import { Head } from '@qat/head'
export default function Doc({ data }) {
  return (
    <Head>
      <title>{data.title}</title>
      {if (data.slug === 'README')}
        <link rel="canonical" href="/docs" />
      {else}
        <link rel="canonical" href={\`/\${data.slug}\`} />
      {/if}
    </Head>
    <article innerHTML={data.html} />
  )
}`, 'doc.qx')
const d2 = signal({ title: 'Readme', slug: 'README', html: '<p>hi</p>' })
const show = signal(true)
render(() => branch(() => (show() ? 0 : -1), [() => component(doc.mod.default, { get data() { return d2() } })]), document.body)
console.log('doc head:', document.head.innerHTML)
d2.set({ title: 'Guide', slug: 'guide', html: '<p>g</p>' })
console.log('after slug change:', document.head.innerHTML)
show.set(false); await Promise.resolve(); await Promise.resolve()
console.log('after unmount (index.html title should be back):', JSON.stringify(document.head.innerHTML))
