<script>
  import { favs, toggle } from '#lib/favs.svelte.js'

  let { data } = $props()
  let q = $state('')
  let by = $state('name')
  let rows = $derived(
    data.items
      .filter((x) => x.name.toLowerCase().includes(q.toLowerCase()))
      .sort((a, b) => (by === 'price' ? a.price - b.price : a.name.localeCompare(b.name))),
  )
</script>

<div class="tools">
  <input id="search" type="search" placeholder="Search" aria-label="Search" bind:value={q} />
  <select id="sort" aria-label="Sort by" bind:value={by}>
    <option value="name">Name</option>
    <option value="price">Price</option>
  </select>
  <span id="count">{rows.length} items</span>
</div>
{#each rows as it (it.id)}
  <div class="row" data-id={it.id}>
    <a class="name" href={`/item/${it.id}`}>{it.name}</a>
    <span>{it.city}</span>
    <span class="price">{it.price.toFixed(2)}</span>
    <button class="fav" aria-label="Favorite" aria-pressed={favs.ids.includes(it.id) ? 'true' : 'false'} onclick={() => toggle(it.id)}>★</button>
  </div>
{/each}
