/** a control, the value the user typed (a checkbox: checked), and the flag @qat/form shows first ('' = valid) */
export interface Case {
  tag: 'input' | 'textarea' | 'select'
  attrs: string
  value: string | boolean
  options?: string[]
  flag: string
}
export declare const CASES: Case[]
