// Probe: the same fake call as api.add, written as an exported async function.
export async function addTodo(title) {
  await new Promise((r) => setTimeout(r, 200))
  return { id: 99, title, done: false }
}
export const api2 = { addTodo }
