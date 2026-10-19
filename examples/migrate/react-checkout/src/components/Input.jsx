import React, { forwardRef } from 'react'

const Input = forwardRef(function Input({ label, value, onChange }, ref) {
  return (
    <label className="field">
      {label}
      <input ref={ref} value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  )
})

export default Input
