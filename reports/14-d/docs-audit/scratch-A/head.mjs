// docs/head.md: both examples, run in happy-dom against dist
import { load, resolveSpec } from './run.mjs'
const q = await import(resolveSpec('qat'))
const { signal, render, component, branch } = q
document.head.innerHTML = '<title>Shop</title><link rel="canonical" href="https://shop.example/">'
const product = await load(`import { Head } from '@qat/head'
export default function Product({ data }) {
  return (
    <article>
      <Head>
        <title>{data.name} · Shop</title>
        <meta name="description" content={data.blurb} />
        <link rel="canonical" href={\`https://shop.example/p/\${data.id}\`} />
      </Head>
      <h1>{data.name}</h1>
    </article>
  )
}`, 'product.qx')
console.log('diag1', product.diagnostics.map((d) => d.code))
const data = signal({ name: 'Mug', blurb: 'A mug', id: 1 })
const show = signal(true)
const stop = render(() => branch(() => (show() ? 0 : -1), [() => component(product.mod.default, { get data() { return data() } })]), document.body)
console.log('mounted head:', document.head.innerHTML)
data.set({ name: 'Cup', blurb: 'A cup', id: 2 })
console.log('after data change:', document.head.innerHTML)
show.set(false)
console.log('after unmount:', document.head.innerHTML)
stop()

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
console.log('diag2', doc.diagnostics.map((d) => d.code + ':' + d.message))
document.head.innerHTML = '<title>Docs</title>'
const d2 = signal({ title: 'Readme', slug: 'README', html: '<p>hi</p>' })
render(() => component(doc.mod.default, { get data() { return d2() } }), document.body)
console.log('doc head:', document.head.innerHTML, '| body:', document.body.innerHTML)
d2.set({ title: 'Guide', slug: 'guide', html: '<p>g</p>' })
console.log('doc head after slug change (choice fixed at setup per docs):', document.head.innerHTML)
