<script>
  import { api } from '#lib/api.js'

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
  let values = $state({ name: '', email: '', qty: '1' })
  let errors = $state({})
  let busy = $state(false)
  let done = $state(0)

  async function submit(e) {
    e.preventDefault()
    const found = Object.fromEntries(
      Object.entries(RULES)
        .map(([k, rule]) => [k, rule(String(values[k]))])
        .filter(([, m]) => m),
    )
    errors = found
    if (Object.keys(found).length) return
    busy = true
    try {
      done = (await api.order({ ...values, qty: Number(values.qty) })).id
    } catch (x) {
      if (x.status !== 422) throw x
      errors = x.body.errors
    } finally {
      busy = false
    }
  }
</script>

<h1>Order</h1>
<form novalidate onsubmit={submit}>
  {#each FIELDS as [name, label, type] (name)}
    <label>
      {label}
      <input id={name} {type} bind:value={values[name]} />
      {#if errors[name]}
        <span class="error" data-for={name}>{errors[name]}</span>
      {/if}
    </label>
  {/each}
  <button id="submit" disabled={busy}>Place the order</button>
</form>
{#if done > 0}
  <p id="done">Order #{done} placed</p>
{/if}
