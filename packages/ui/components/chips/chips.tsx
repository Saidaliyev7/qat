// <ChipsInput> (qat/ui, 9b B2), the .tsx twin of chips.qx: the same component, the same output.
import { For, emits, shallow, state, watch, withModifiers, type Events, type QatNode } from '@qatjs/core'
import { uid, say } from '../_core/core.ts'
import { Field } from '../input/input.tsx'
import '../_core/core.css'
import '../input/input.css'
import './chips.css'

export default function ChipsInput(
  props: {
    label: QatNode
    values?: string[]
    placeholder?: string
    help?: QatNode
    error?: QatNode
    max?: number
    validate?: (v: string) => true | string
    disabled?: boolean
    removeLabel?: (v: string) => string
  } & Events<{ 'update:values': string[] }>,
) {
  const emit = emits<{ 'update:values': string[] }>()
  const chips = shallow<string[]>(props.values ?? [])
  watch(
    () => props.values,
    (v) => chips.set(v ?? []),
  )
  const text = state('')
  const why = state('')
  const said = state('')
  let input!: HTMLInputElement
  const id = `${uid('chips')}` // (a template literal: a string, not a signal)
  const set = (next: string[], news: string) => {
    chips.set(next)
    said.set(news)
    emit('update:values', next)
  }
  // (what was typed or pasted: each value between commas or lines, trimmed, new, valid, within max)
  const take = (typed: string) => {
    const out = [...chips()]
    why.set('')
    for (const v of typed
      .split(/[,\n]/)
      .map((x) => x.trim())
      .filter(Boolean)) {
      const ok = props.validate ? props.validate(v) : true
      if (ok !== true) why.set(ok)
      else if (props.max && out.length >= props.max) why.set(say('atMost', 'At most {n}', { n: props.max }))
      else if (!out.includes(v)) out.push(v)
    }
    text.set(why() ? typed : '')
    // (the text may already be '' — after a paste the field still shows it)
    input.value = text()
    if (out.length !== chips().length)
      set(out, say('added', '{names} added', { names: out.slice(chips().length).join(', ') }))
  }
  const remove = (v: string) => {
    set(
      chips().filter((c) => c !== v),
      say('removed', '{name} removed', { name: v }),
    )
    input.focus()
  }
  const key = (e: KeyboardEvent) => {
    if ((e.key === 'Enter' || e.key === ',') && text().trim()) return (e.preventDefault(), take(text()))
    if (e.key === 'Backspace' && !text() && chips().length) (e.preventDefault(), remove(chips()[chips().length - 1]))
  }
  return (
    <Field label={props.label} help={props.help} error={why() || props.error} disabled={props.disabled} id={id}>
      {/* qat-ignore QX-A11Y-CLICK — the click only focuses the input inside, which has the keys */}
      <span class="ui-control ui-chips" on:click={() => input.focus()}>
        <For each={chips()} key={(c) => c}>
          {(c) => (
            <span class="ui-chips-item">
              {c()}
              <button
                type="button"
                class="ui-chips-remove"
                aria-label={props.removeLabel?.(c()) ?? say('removeItem', 'Remove {name}', { name: c() })}
                disabled={props.disabled}
                on:click={withModifiers(() => remove(c()), ['stop'])}
              >
                <svg
                  viewBox="0 0 20 20"
                  aria-hidden="true"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.5"
                  stroke-linecap="round"
                >
                  <path d="M6 6l8 8M14 6l-8 8"></path>
                </svg>
              </button>
            </span>
          )}
        </For>
        <input
          ref={input}
          id={id}
          class="ui-input"
          autocomplete="off"
          placeholder={chips().length ? '' : props.placeholder}
          value={text()}
          aria-invalid={why() || props.error ? 'true' : undefined}
          aria-describedby={why() || props.error || props.help ? id + '-help' : undefined}
          disabled={props.disabled}
          on:input={(e, el, v: string) => (/[,\n]/.test(v) ? take(v) : (text.set(v), why.set('')))}
          on:keydown={key}
          on:blur={() => text().trim() && take(text())}
        />
      </span>
      <span class="ui-sr-only" role="status">
        {said()}
      </span>
    </Field>
  )
}
