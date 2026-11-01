// TODO:qat forwardRef: a parent’s ref gets what this component expose()s, not an element — expose({ focus: () => forwardedRef.focus() }) what it needs (original: forwardRef(function Input({ label, value, onChange }, ref) { …)

const Input = function Input({ label, value, onChange }, ) {
  let forwardedRef: any
  return (
    <label class="field">
      {label}
      <input ref={forwardedRef} value={value} on:input={(e) => onChange(e.target.value)} />
    </label>
  )
}

export default Input
