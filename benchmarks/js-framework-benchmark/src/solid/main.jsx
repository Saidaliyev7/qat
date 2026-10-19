// SolidJS keyed implementation, as in krausest/js-framework-benchmark (frameworks/keyed/solid).
import { createSignal, createSelector, batch, For } from 'solid-js'
import { render } from 'solid-js/web'
import { buildData } from '../shared/data.js'

const make = (n) =>
  buildData(n, (l) => {
    const [label, setLabel] = createSignal(l)
    return { label, setLabel }
  })

const Button = ({ id, text, fn }) => (
  <div class="col-sm-6 smallpad">
    <button id={id} class="btn btn-primary btn-block" type="button" onClick={fn}>
      {text}
    </button>
  </div>
)

const App = () => {
  const [data, setData] = createSignal([]),
    [selected, setSelected] = createSignal(null),
    run = () => setData(make(1000)),
    runLots = () => setData(make(10000)),
    add = () => setData((d) => [...d, ...make(1000)]),
    update = () =>
      batch(() => {
        for (let i = 0, d = data(), len = d.length; i < len; i += 10) d[i].label.setLabel((l) => l + ' !!!')
      }),
    swapRows = () => {
      const list = data().slice()
      if (list.length > 998) {
        let item = list[1]
        list[1] = list[998]
        list[998] = item
        setData(list)
      }
    },
    clear = () => setData([]),
    remove = (id) =>
      setData((d) => {
        const idx = d.findIndex((datum) => datum.id === id)
        return [...d.slice(0, idx), ...d.slice(idx + 1)]
      }),
    isSelected = createSelector(selected)

  return (
    <div class="container">
      <div class="jumbotron">
        <div class="row">
          <div class="col-md-6">
            <h1>SolidJS Keyed</h1>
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
            {(row) => {
              let rowId = row.id
              return (
                <tr class={isSelected(rowId) ? 'danger' : ''}>
                  <td class="col-md-1" textContent={rowId} />
                  <td class="col-md-4">
                    <a onClick={[setSelected, rowId]} textContent={row.label.label()} />
                  </td>
                  <td class="col-md-1">
                    <a onClick={[remove, rowId]}>
                      <span class="glyphicon glyphicon-remove" aria-hidden="true" />
                    </a>
                  </td>
                  <td class="col-md-6" />
                </tr>
              )
            }}
          </For>
        </tbody>
      </table>
      <span class="preloadicon glyphicon glyphicon-remove" aria-hidden="true" />
    </div>
  )
}

render(App, document.getElementById('main'))
