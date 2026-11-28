import { Slot, component$, useContextProvider, useSignal, useVisibleTask$ } from '@builder.io/qwik'
import { Link, useLocation } from '@builder.io/qwik-city'
import { Favs } from '../favs'

export default component$(() => {
  const ids = useSignal<number[]>([])
  useContextProvider(Favs, ids)
  const loc = useLocation()
  // (the favorites are the browser's: read once the page is there)
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(
    () => {
      try {
        ids.value = JSON.parse(localStorage.getItem('favs') ?? '[]')
      } catch {
        ids.value = []
      }
    },
    { strategy: 'document-ready' },
  )
  return (
    <>
      <header>
        <Link href="/" aria-current={loc.url.pathname === '/' ? 'page' : undefined}>
          Catalog
        </Link>
        <Link href="/order" aria-current={loc.url.pathname.startsWith('/order') ? 'page' : undefined}>
          Order
        </Link>
        <span class="favs">
          Favorites: <b id="favs">{ids.value.length}</b>
        </span>
      </header>
      <main>
        <Slot />
      </main>
    </>
  )
})
