# `<Head>`

```jsx
// product.qx
import { Head } from '@qat/head'

export default function Product({ data }) {
  return (
    <article>
      <Head>
        <title>{data.name} · Shop</title>
        <meta name="description" content={data.blurb} />
        <link rel="canonical" href={`https://shop.example/p/${data.id}`} />
      </Head>
      <h1>{data.name}</h1>
    </article>
  )
}
```

- The elements move into `document.head` and stay reactive.
- **Deduplicated**: one `title`; `meta` by `name` or `property`; `link` by `rel` + `href`. For each,
  the most recently mounted `<Head>` wins — a page's over its layout's — and unmounting restores the
  previous one, or the page's own from `index.html`.
- A `<Head>` inside a hidden `keep` page drops out until the page is shown again.
- On a server-rendered route the winners are written into `<head>`, and the browser's `<Head>`
  takes them over when the page resumes ([server rendering](server.md)).
