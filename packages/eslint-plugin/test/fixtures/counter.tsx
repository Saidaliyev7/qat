import { state } from '@qatjs/core'

export function Counter() {
  const count = state(0)
  return <button className="btn" on:click={() => count.set(count() + 1)}>{count()}</button>
}
