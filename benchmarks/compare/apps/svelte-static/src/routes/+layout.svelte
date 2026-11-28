<script>
  import { page } from '$app/state'
  import { onMount } from 'svelte'
  import { favs, restore } from '#lib/favs.svelte.js'
  import '../app.css'

  let { children } = $props()
  onMount(restore)
</script>

<header>
  <a href="/" aria-current={page.url.pathname === '/' ? 'page' : undefined}>Catalog</a>
  <a href="/order" aria-current={page.url.pathname === '/order' ? 'page' : undefined}>Order</a>
  <span class="favs">
    Favorites: <b id="favs">{favs.ids.length}</b>
  </span>
</header>
<main>
  {@render children()}
</main>
