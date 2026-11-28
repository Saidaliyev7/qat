<script setup>
import { RouterLink, useRoute } from 'vue-router'
import { api } from '../api.js'
import { useFavs } from '../favs.js'
import { useLoad } from '../load.js'

const route = useRoute()
const favs = useFavs()
const { data, loading } = useLoad(
  () => 'item:' + route.params.id,
  (o) => api.item(route.params.id, o),
)
</script>

<template>
  <p v-if="loading" id="loading">Loading…</p>
  <template v-else-if="data">
    <h1>{{ data.name }}</h1>
    <p>{{ data.about }}</p>
    <p>{{ data.city }} · {{ data.price.toFixed(2) }}</p>
    <button id="add" :aria-pressed="favs.ids.includes(data.id) ? 'true' : 'false'" @click="favs.toggle(data.id)">★ Favorite</button>
  </template>
  <p><RouterLink class="back" to="/">Back to the catalog</RouterLink></p>
</template>
