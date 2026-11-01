import { state, emits, expose, type Events, type Ref } from 'qat'

export interface CounterHandle { reset(): void }

export default function Counter(props: { value?: number; ref?: Ref<CounterHandle> } & Events<{ 'update:value': number }>) {
  const emit = emits<{ 'update:value': number }>()
  const local = state(0)
  expose({ reset: () => local.set(0) })
  return <button on:click={() => emit('update:value', (props.value ?? 0) + 1)}>{props.value} {local()}</button>
}
