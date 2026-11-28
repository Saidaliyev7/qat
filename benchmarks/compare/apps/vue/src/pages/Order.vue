<script setup>
import { reactive, ref } from 'vue'
import { api } from '../api.js'

const RULES = {
  name: (v) => (v.trim().length >= 2 ? '' : 'Enter your name'),
  email: (v) => (/^\S+@\S+\.\S+$/.test(v) ? '' : 'Enter an email address'),
  qty: (v) => (Number(v) >= 1 && Number(v) <= 10 ? '' : 'From 1 to 10'),
}
const FIELDS = [
  ['name', 'Name', 'text'],
  ['email', 'Email', 'email'],
  ['qty', 'Quantity', 'number'],
]
const values = reactive({ name: '', email: '', qty: '1' })
const errors = ref({})
const busy = ref(false)
const done = ref(0)
async function submit() {
  const found = Object.fromEntries(
    Object.entries(RULES)
      .map(([k, rule]) => [k, rule(String(values[k]))])
      .filter(([, m]) => m),
  )
  errors.value = found
  if (Object.keys(found).length) return
  busy.value = true
  try {
    done.value = (await api.order({ ...values, qty: Number(values.qty) })).id
  } catch (x) {
    if (x.status !== 422) throw x
    errors.value = x.body.errors
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <h1>Order</h1>
  <form novalidate @submit.prevent="submit">
    <label v-for="[name, label, type] in FIELDS" :key="name">
      {{ label }}
      <input :id="name" v-model="values[name]" :type="type" />
      <span v-if="errors[name]" class="error" :data-for="name">{{ errors[name] }}</span>
    </label>
    <button id="submit" :disabled="busy">Place the order</button>
  </form>
  <p v-if="done > 0" id="done">Order #{{ done }} placed</p>
</template>
