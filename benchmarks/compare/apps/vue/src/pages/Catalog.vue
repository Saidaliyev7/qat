<script setup>
import { computed, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { api } from '../api.js'
import { useFavs } from '../favs.js'
import { useLoad } from '../load.js'

const favs = useFavs()
const { data, loading } = useLoad(() => 'items', api.items)
const q = ref('')
const by = ref('name')
const rows = computed(() =>
  (data.value ?? [])
    .filter((x) => x.name.toLowerCase().includes(q.value.toLowerCase()))
    .sort((a, b) => (by.value === 'price' ? a.price - b.price : a.name.localeCompare(b.name))),
)
</script>

<template>
  <div class="tools">
    <input id="search" v-model="q" type="search" placeholder="Search" aria-label="Search" />
    <select id="sort" v-model="by" aria-label="Sort by">
      <option value="name">Name</option>
      <option value="price">Price</option>
    </select>
    <span id="count">{{ rows.length }} items</span>
  </div>
  <p v-if="loading" id="loading">Loading…</p>
  <div v-for="it in rows" :key="it.id" class="row" :data-id="it.id">
    <RouterLink class="name" :to="`/item/${it.id}`">{{ it.name }}</RouterLink>
    <span>{{ it.city }}</span>
    <span class="price">{{ it.price.toFixed(2) }}</span>
    <button class="fav" aria-label="Favorite" :aria-pressed="favs.ids.includes(it.id) ? 'true' : 'false'" @click="favs.toggle(it.id)">★</button>
  </div>
</template>
