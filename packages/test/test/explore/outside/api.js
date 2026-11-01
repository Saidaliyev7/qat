// The outside reviewer's fake API (Phase 14 D, reports/14-d/todo-app/src/api.js): an answer after a
// real delay — what it returns is what a race needs, so explore answers through it.
const later = (value, ms) => new Promise((resolve) => setTimeout(() => resolve(structuredClone(value)), ms))
export const extra = { rename: (id, title) => later({ id, title }, 150) }
