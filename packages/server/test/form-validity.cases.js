// The shared validation table of progressive forms (additions §6.2.0: one schema, both sides).
// Each row is a control (its markup attributes, as `field()` writes them from the schema) and a
// value the user typed; `flag` is the validity flag @qatjs/form shows first ('' = valid).
//
// Read by packages/server/test/form.test.ts (the server's `validity()`, which a form posted without
// JavaScript is validated with) and by examples/ssr/e2e/forms.spec.js (Chrome's own constraint
// validation, which the reactive form reads): both must give `flag` for every row.
export const CASES = [
  // required
  { tag: 'input', attrs: 'required', value: '', flag: 'valueMissing' },
  { tag: 'input', attrs: 'required', value: 'x', flag: '' },
  { tag: 'input', attrs: '', value: '', flag: '' },
  { tag: 'textarea', attrs: 'required', value: '', flag: 'valueMissing' },
  { tag: 'input', attrs: 'type="checkbox" required', value: false, flag: 'valueMissing' },
  { tag: 'input', attrs: 'type="checkbox" required', value: true, flag: '' },
  { tag: 'input', attrs: 'type="checkbox"', value: false, flag: '' },
  // email
  { tag: 'input', attrs: 'type="email"', value: 'ada@example.org', flag: '' },
  { tag: 'input', attrs: 'type="email"', value: 'ada', flag: 'typeMismatch' },
  { tag: 'input', attrs: 'type="email"', value: 'ada@', flag: 'typeMismatch' },
  { tag: 'input', attrs: 'type="email"', value: 'ada@localhost', flag: '' },
  { tag: 'input', attrs: 'type="email"', value: 'a b@example.org', flag: 'typeMismatch' },
  { tag: 'input', attrs: 'type="email" required', value: '', flag: 'valueMissing' },
  { tag: 'input', attrs: 'type="email"', value: '', flag: '' },
  // url
  { tag: 'input', attrs: 'type="url"', value: 'https://gov.example/forms', flag: '' },
  { tag: 'input', attrs: 'type="url"', value: 'gov.example', flag: 'typeMismatch' },
  // pattern
  { tag: 'input', attrs: 'pattern="[A-Z]{2}\\d{4}"', value: 'AB1234', flag: '' },
  { tag: 'input', attrs: 'pattern="[A-Z]{2}\\d{4}"', value: 'ab1234', flag: 'patternMismatch' },
  { tag: 'input', attrs: 'pattern="[A-Z]{2}\\d{4}"', value: 'AB12345', flag: 'patternMismatch' },
  { tag: 'input', attrs: 'pattern="[A-Z]{2}\\d{4}"', value: '', flag: '' },
  { tag: 'input', attrs: 'type="tel" pattern="\\+?[0-9 ]+"', value: '+44 20 7946 0000', flag: '' },
  { tag: 'input', attrs: 'type="email" pattern=".+@gov\\.example"', value: 'ada@example.org', flag: 'patternMismatch' },
  // lengths (a typed value)
  { tag: 'input', attrs: 'minlength="3"', value: 'ab', flag: 'tooShort' },
  { tag: 'input', attrs: 'minlength="3"', value: 'abc', flag: '' },
  { tag: 'input', attrs: 'minlength="3"', value: '', flag: '' },
  { tag: 'input', attrs: 'required minlength="3"', value: '', flag: 'valueMissing' },
  { tag: 'textarea', attrs: 'minlength="10"', value: 'too short', flag: 'tooShort' },
  { tag: 'textarea', attrs: 'minlength="10"', value: 'long enough now', flag: '' },
  { tag: 'input', attrs: 'type="password" minlength="8"', value: 'secret', flag: 'tooShort' },
  // numbers
  { tag: 'input', attrs: 'type="number" min="18"', value: '17', flag: 'rangeUnderflow' },
  { tag: 'input', attrs: 'type="number" min="18"', value: '18', flag: '' },
  { tag: 'input', attrs: 'type="number" max="120"', value: '121', flag: 'rangeOverflow' },
  { tag: 'input', attrs: 'type="number" min="18" max="120"', value: '40', flag: '' },
  { tag: 'input', attrs: 'type="number"', value: '2.5', flag: 'stepMismatch' },
  { tag: 'input', attrs: 'type="number" step="0.5"', value: '2.5', flag: '' },
  { tag: 'input', attrs: 'type="number" step="any"', value: '2.25', flag: '' },
  { tag: 'input', attrs: 'type="number" min="1" step="2"', value: '4', flag: 'stepMismatch' },
  { tag: 'input', attrs: 'type="number" min="1" step="2"', value: '5', flag: '' },
  { tag: 'input', attrs: 'type="number" required', value: '', flag: 'valueMissing' },
  { tag: 'input', attrs: 'type="number" min="0"', value: '-1', flag: 'rangeUnderflow' },
  // dates
  { tag: 'input', attrs: 'type="date" min="2026-01-01"', value: '2025-12-31', flag: 'rangeUnderflow' },
  { tag: 'input', attrs: 'type="date" min="2026-01-01" max="2026-12-31"', value: '2026-06-15', flag: '' },
  { tag: 'input', attrs: 'type="date" max="2026-12-31"', value: '2027-01-01', flag: 'rangeOverflow' },
  { tag: 'input', attrs: 'type="date" required', value: '', flag: 'valueMissing' },
  // selects
  { tag: 'select', attrs: 'required', options: ['', 'a', 'b'], value: '', flag: 'valueMissing' },
  { tag: 'select', attrs: 'required', options: ['', 'a', 'b'], value: 'b', flag: '' },
  // the order @qatjs/form shows them in: valueMissing before the rest, then typeMismatch, pattern, …
  { tag: 'input', attrs: 'type="email" minlength="20"', value: 'ab', flag: 'typeMismatch' },
  { tag: 'input', attrs: 'pattern="[0-9]+" minlength="4"', value: 'ab', flag: 'patternMismatch' },
]
