// <OtpField> (qat/ui, 9b B2 wave 3), the .tsx twin of otp.qx: the same component, the same output.
import { For, emits, shallow, watch, type Events, type QatNode } from '@qatjs/core'
import { count, uid, say } from '../_core/core.ts'
import { Field } from '../input/input.tsx'
import '../input/input.css'
import './otp.css'

export default function OtpField(
  props: {
    label: string
    length?: number
    value?: string
    help?: QatNode
    error?: QatNode
    disabled?: boolean
  } & Events<{ 'update:value': string; complete: string }>,
) {
  const emit = emits<{ 'update:value': string; complete: string }>()
  const n = `${count(props.length ?? 6, 64)}` // (a template literal: a string, not a signal)
  const digits = shallow<string[]>(Array.from({ length: +n }, (_, i) => props.value?.[i] ?? ''))
  let cells!: HTMLDivElement
  // (a code set or taken away from outside — cleared after a wrong one — is the cells': they kept
  // what was typed, D348)
  watch(
    () => props.value,
    (v) => (v ?? '') !== digits().join('') && digits.set(Array.from({ length: +n }, (_, i) => v?.[i] ?? '')),
  )
  const id = `${uid('otp')}` // (a template literal: a string, not a signal)
  const focus = (i: number) => (cells.children[Math.max(0, Math.min(+n - 1, i))] as HTMLElement | undefined)?.focus()
  const set = (next: string[]) => {
    digits.set(next)
    const code = next.join('')
    emit('update:value', code)
    if (code.length === +n) emit('complete', code)
  }
  // (what was typed or pasted into cell i: its digits, from i on)
  const typed = (i: number, text: string, el: HTMLInputElement) => {
    const d = text
      .replace(/\D/g, '')
      .slice(0, +n - i)
      .split('')
    el.value = digits()[i]
    if (!d.length) return
    const next = [...digits()]
    d.forEach((c, k) => (next[i + k] = c))
    set(next)
    focus(i + d.length)
  }
  const key = (e: KeyboardEvent, i: number) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
      return (e.preventDefault(), focus(i + (e.key === 'ArrowLeft' ? -1 : 1)))
    if (e.key !== 'Backspace') return
    e.preventDefault()
    const at = digits()[i] ? i : i - 1
    if (at < 0) return
    const next = [...digits()]
    next[at] = ''
    set(next)
    focus(at)
  }
  return (
    <Field label={props.label} help={props.help} error={props.error} disabled={props.disabled} id={id}>
      <div ref={cells} class="ui-otp" role="group" aria-label={props.label}>
        {/* (by index: a cell is the same node while its digit changes, and keeps the focus) */}
        <For each={Array.from({ length: +n }, (_, k) => k)}>
          {(i) => (
            <input
              id={i ? undefined : id}
              class="ui-otp-cell"
              inputmode="numeric"
              autocomplete={i ? 'off' : 'one-time-code'}
              aria-label={say('digit', 'Digit {n} of {count}', { n: i + 1, count: n })}
              aria-invalid={props.error ? 'true' : undefined}
              aria-describedby={props.error || props.help ? id + '-help' : undefined}
              value={digits()[i]}
              disabled={props.disabled}
              on:input={(e, el, v: string) => typed(i, v, el)}
              on:keydown={(e) => key(e, i)}
              on:focus={(e, el) => el.select()}
            />
          )}
        </For>
      </div>
    </Field>
  )
}
