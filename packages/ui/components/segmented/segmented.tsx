// <Segmented> (qat/ui, 9b B2), the .tsx twin of segmented.qx: the same component, the same output.
import { For, emits, state, watch, type Events } from '@qatjs/core'
import { step, listOf } from '../_core/core.ts'
import '../_core/core.css'
import './segmented.css'

export interface SegmentedOption {
  value: string
  label: string
  disabled?: boolean
}

export default function Segmented(
  props: { options: SegmentedOption[]; value?: string; label: string; disabled?: boolean } & Events<{
    'update:value': string
  }>,
) {
  const emit = emits<{ 'update:value': string }>()
  const chosen = state(props.value ?? listOf(props.options)[0]?.value)
  watch(
    () => props.value,
    (v) => chosen.set(v ?? chosen()),
  )
  let group!: HTMLDivElement
  const choose = (i: number) => {
    chosen.set(listOf(props.options)[i].value)
    emit('update:value', chosen())
    ;(group.children[i] as HTMLElement | undefined)?.focus()
  }
  const move = (e: KeyboardEvent) => {
    const at = listOf(props.options).findIndex((o) => o.value === chosen())
    const skip = (i: number) => !!listOf(props.options)[i].disabled
    const next =
      step(e.key, at, listOf(props.options).length, skip, 'x') ??
      step(e.key, at, listOf(props.options).length, skip, 'y')
    if (next !== null && !props.disabled) (e.preventDefault(), choose(next))
  }
  return (
    <div
      ref={group}
      role="radiogroup"
      aria-label={props.label}
      aria-disabled={props.disabled ? 'true' : undefined}
      class="ui-segmented"
      on:keydown={move}
    >
      <For each={listOf(props.options)} key={(o) => o.value}>
        {(o) => (
          <button
            type="button"
            role="radio"
            class="ui-segmented-option"
            aria-checked={o().value === chosen() ? 'true' : 'false'}
            tabindex={o().value === chosen() ? 0 : -1}
            disabled={props.disabled || o().disabled}
            on:click={() => choose(listOf(props.options).findIndex((x) => x.value === o().value))}
          >
            {o().label}
          </button>
        )}
      </For>
    </div>
  )
}
