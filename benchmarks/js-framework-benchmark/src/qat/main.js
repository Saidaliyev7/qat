// Qat keyed implementation, written against the raw runtime API (no compiler).
import { batch, component, list, on, prop, render, selector, signal, template } from '@qatjs/core'
import { buildData } from '../shared/data.js'

const rowTpl = template(
  '<tr><td class="col-md-1"></td><td class="col-md-4"><a></a></td><td class="col-md-1"><a><span class="glyphicon glyphicon-remove" aria-hidden="true"></span></a></td><td class="col-md-6"></td></tr>',
)
const button = (id, label) =>
  `<div class="col-sm-6 smallpad"><button id="${id}" class="btn btn-primary btn-block" type="button">${label}</button></div>`
const appTpl = template(
  '<div class="container"><div class="jumbotron"><div class="row"><div class="col-md-6"><h1>Qat Keyed</h1></div><div class="col-md-6"><div class="row">' +
    button('run', 'Create 1,000 rows') +
    button('runlots', 'Create 10,000 rows') +
    button('add', 'Append 1,000 rows') +
    button('update', 'Update every 10th row') +
    button('clear', 'Clear') +
    button('swaprows', 'Swap Rows') +
    '</div></div></div></div><table class="table table-hover table-striped test-data"><tbody></tbody></table><span class="preloadicon glyphicon glyphicon-remove" aria-hidden="true"></span></div>',
)

function App() {
  const data = signal([])
  const selected = signal(null)
  const isSelected = selector(selected)
  const make = (n) => buildData(n, signal)
  const actions = {
    run: () => data.set(make(1000)),
    runlots: () => data.set(make(10000)),
    add: () => data.set([...data(), ...make(1000)]),
    update: () =>
      batch(() => {
        const d = data()
        for (let i = 0; i < d.length; i += 10) d[i].label.update((l) => l + ' !!!')
      }),
    clear: () => data.set([]),
    swaprows: () => {
      const d = data().slice()
      if (d.length > 998) {
        const t = d[1]
        d[1] = d[998]
        d[998] = t
        data.set(d)
      }
    },
  }
  const remove = (id) => {
    const d = data()
    const i = d.findIndex((r) => r.id === id)
    data.set([...d.slice(0, i), ...d.slice(i + 1)])
  }

  const el = appTpl()
  for (const id in actions) on(el.querySelector('#' + id), 'click', actions[id])
  el.querySelector('tbody').append(
    list(data, (row) => {
      const tr = rowTpl()
      const td1 = tr.firstChild
      const a = td1.nextSibling.firstChild
      const id = row.id
      td1.textContent = id
      prop(a, 'textContent', row.label)
      prop(tr, 'className', () => (isSelected(id) ? 'danger' : ''))
      on(a, 'click', () => selected.set(id))
      on(td1.nextSibling.nextSibling.firstChild, 'click', () => remove(id))
      return tr
    }),
  )
  return el
}

render(() => component(App, {}), document.getElementById('main'))
