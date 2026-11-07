// Qat keyed implementation in standard .tsx (additions §3.3: matches the .qx build). The selection
// is written as it reads, `class:danger={selected() === id}`: the compiler makes it one selector for
// the list (Phase 10a (c)), as it does for the .qx build.
import { signal, type Signal, shallow, state, batch, For } from '@qatjs/core'
import { buildData } from '../shared/data.js'
import Button from './button'

type Row = { id: number; label: Signal<string> }
const make = (n: number): Row[] => buildData(n, signal)

export default function App() {
  const data = shallow<Row[]>([])
  const selected = state<number | null>(null)

  const run = () => data.set(make(1000))
  const runLots = () => data.set(make(10000))
  const add = () => data.set([...data(), ...make(1000)])
  const clear = () => data.set([])
  const update = () =>
    batch(() => {
      for (let i = 0; i < data().length; i += 10) data()[i].label.update((l) => l + ' !!!')
    })
  const swapRows = () => {
    const d = data().slice()
    if (d.length > 998) {
      const t = d[1]
      d[1] = d[998]
      d[998] = t
      data.set(d)
    }
  }
  const remove = (id: number) => {
    const i = data().findIndex((r) => r.id === id)
    data.set([...data().slice(0, i), ...data().slice(i + 1)])
  }

  return (
    <div class="container">
      <div class="jumbotron">
        <div class="row">
          <div class="col-md-6">
            <h1>Qat Keyed (.tsx)</h1>
          </div>
          <div class="col-md-6">
            <div class="row">
              <Button id="run" text="Create 1,000 rows" fn={run} />
              <Button id="runlots" text="Create 10,000 rows" fn={runLots} />
              <Button id="add" text="Append 1,000 rows" fn={add} />
              <Button id="update" text="Update every 10th row" fn={update} />
              <Button id="clear" text="Clear" fn={clear} />
              <Button id="swaprows" text="Swap Rows" fn={swapRows} />
            </div>
          </div>
        </div>
      </div>
      <table class="table table-hover table-striped test-data">
        <tbody>
          <For each={data()}>
            {({ id, label }) => (
              <tr class:danger={selected() === id}>
                <td class="col-md-1" textContent={id} />
                <td class="col-md-4">
                  <a on:click={() => selected.set(id)} textContent={label()} />
                </td>
                <td class="col-md-1">
                  <a on:click={() => remove(id)}>
                    <span class="glyphicon glyphicon-remove" aria-hidden="true" />
                  </a>
                </td>
                <td class="col-md-6" />
              </tr>
            )}
          </For>
        </tbody>
      </table>
      <span class="preloadicon glyphicon glyphicon-remove" aria-hidden="true" />
    </div>
  )
}
