<script>
  import { favs, toggle } from '#lib/favs.svelte.js'

  let { data } = $props()
</script>

<h1>{data.item.name}</h1>
<p>{data.item.about}</p>
<p>{data.item.city} · {data.item.price.toFixed(2)}</p>
<button id="add" aria-pressed={favs.ids.includes(data.item.id) ? 'true' : 'false'} onclick={() => toggle(data.item.id)}>★ Favorite</button>
<p><a class="back" href="/">Back to the catalog</a></p>
