<script setup>
import { RouterLink, RouterView } from 'vue-router'
import { useFavs } from './favs.js'

const favs = useFavs()
</script>

<template>
  <header>
    <RouterLink to="/">Catalog</RouterLink>
    <RouterLink to="/order">Order</RouterLink>
    <span class="favs">
      Favorites: <b id="favs">{{ favs.count }}</b>
    </span>
  </header>
  <main>
    <RouterView />
  </main>
</template>
