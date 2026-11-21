// <Form>, <Field> (qat/ui, 9c B1), the .tsx twin of form.qx: the same components, the same output.
import { If, inject, onMount, provide, state, type QatNode } from '@qatjs/core'
import { uid } from '../_core/core.ts'
import { Field as Frame } from '../input/input.tsx'
import '../input/input.css'
import './form.css'

/** what <Field> reads of a form(): a schema's form or a contract's */
export interface BoundForm {
  field(name: string): (el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement) => void
  readonly errors: Record<string, string>
  readonly submitting: boolean
  submit(handler?: (values: any) => unknown): (event?: Event) => Promise<void>
}

const FORM = Symbol('qat/ui form')

/** the <form>: `of` is the form() its fields bind to, `submit` runs with the values once every field is valid */
export function Form(props: {
  of: BoundForm
  submit?: (values: any) => unknown
  label?: string
  class?: string
  children?: QatNode
}) {
  provide(FORM, props.of)
  return (
    <form
      class={props.class ? `ui-form ${props.class}` : 'ui-form'}
      novalidate
      aria-label={props.label}
      on:submit={(e) => props.of.submit(props.submit)(e)}
    >
      {props.children}
    </form>
  )
}

/** a field of the form around it (or of `of`): label, control, help or error, the required marker */
export function Field(props: {
  name: string
  label: QatNode
  help?: QatNode
  of?: BoundForm
  placeholder?: string
  autocomplete?: string
  size?: 'sm' | 'md' | 'lg'
  children?: QatNode
}) {
  const f: BoundForm = props.of ?? inject<BoundForm>(FORM)
  const id = `${uid('field')}` // (a template literal: a string, not a signal)
  const required = state(false)
  let box: HTMLElement | undefined
  /** the control, bound: f.field sets its type, name, required and limits; the marker follows `required` */
  const bind = (el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement) => {
    f.field(props.name)(el)
    required.set(el.required || !!el.getAttribute?.('required'))
  }
  // (a control given as the child: bound once it is in the field)
  onMount(() => {
    const el = props.children && box?.querySelector<HTMLInputElement>('input, select, textarea')
    if (!el) return
    el.id ||= id
    bind(el)
  })
  const error = () => f.errors[props.name]
  const described = () => (error() || props.help ? id + '-help' : undefined)
  return (
    <Frame id={id} label={props.label} help={props.help} error={error()} required={required()} size={props.size}>
      <If
        when={props.children}
        fallback={
          <span class="ui-control">
            <input
              ref={(el) => bind(el)}
              id={id}
              class="ui-input"
              placeholder={props.placeholder}
              autocomplete={props.autocomplete as AutoFill | undefined}
              aria-describedby={described()}
            />
          </span>
        }
      >
        <span ref={box} class="ui-control ui-field-given">
          {props.children}
        </span>
      </If>
    </Frame>
  )
}
