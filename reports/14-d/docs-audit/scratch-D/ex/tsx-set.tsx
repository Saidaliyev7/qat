import { state } from 'qat'
const inc = (v: number) => v + 1
export default function C() {
  const n = state(0)
  const cb = state<() => void>(() => {})
  return <button on:click={() => { n.set(inc); cb.set(() => console.log(1)) }}>{n()}</button>
}
