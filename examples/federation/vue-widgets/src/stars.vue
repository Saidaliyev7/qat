<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{ value: number; max?: number; label?: string }>()
const emit = defineEmits<{ (e: 'rate', value: number): void }>()
const stars = computed(() => Array.from({ length: props.max ?? 5 }, (_, i) => i + 1))
</script>

<template>
  <div class="stars" role="radiogroup" :aria-label="label ?? 'Rating'">
    <button v-for="n in stars" :key="n" type="button" role="radio" :aria-checked="n === value" :class="{ on: n <= value }" @click="emit('rate', n)">★</button>
    <output>{{ value }} / {{ max ?? 5 }}</output>
  </div>
</template>

<style scoped>
.stars button { border: 0; background: none; font-size: 1.25rem; color: #767676; cursor: pointer; }
.stars button.on { color: #8a5a00; }
</style>
