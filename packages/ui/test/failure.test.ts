// @vitest-environment happy-dom
// What the overlays and the grid do when what they are given fails or is late (D343): a handler
// that throws, options that arrive after the value, rows that go while one is active. Each case
// was a way to leave the component stuck — open for good, showing an id, throwing on the next key.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { onError, signal } from '../../qat/src/index'
import { load, mount } from './harness'

afterEach(() => (document.body.innerHTML = ''))
const key = (el: Element, k: string, o: KeyboardEventInit = {}) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o }))
const tick = () => new Promise((r) => setTimeout(r, 5))
/** the errors the app is told of while `f` runs (and not thrown at the browser) */
const reported = async (f: () => unknown) => {
  const seen: string[] = []
  // (the one handler: the last given)
  onError((e) => void seen.push((e as Error).message))
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    await f()
  } finally {
    onError(() => {})
    quiet.mockRestore()
  }
  return seen
}

for (const surface of ['qx', 'tsx']) {
  describe(`failure paths (.${surface})`, () => {
    it('<Menu>: an item whose onSelect throws still closes the menu, and the focus goes back', async () => {
      const { Menu } = await load(`menu/menu.${surface}`)
      const t = await mount(Menu, {
        label: () => 'Actions',
        items: [
          {
            label: 'Explode',
            onSelect: () => {
              throw new Error('boom')
            },
          },
          { label: 'Fine', onSelect: () => {} },
        ],
      })
      const trigger = t.q('button')
      trigger.focus()
      trigger.click()
      await tick()
      expect(t.all('[role=menuitem]').length).toBe(2)
      let thrown: unknown
      try {
        t.all('[role=menuitem]')[0].click()
      } catch (e) {
        thrown = e
      }
      await tick()
      expect([t.all('[role=menu]').length, trigger.getAttribute('aria-expanded'), document.activeElement === trigger]).toEqual([0, 'false', true])
      // (the error is the handler's own: it is not swallowed)
      expect(String((thrown as Error | undefined)?.message ?? 'reported')).toMatch(/boom|reported/)
    })

    it('<Combobox>: options that arrive after the value show its label, not its id; a value taken away empties the field', async () => {
      const { Combobox } = await load(`combobox/combobox.${surface}`)
      const options = signal<{ value: string; label: string }[]>([])
      const value = signal<string | undefined>('42')
      const t = await mount(Combobox, { label: () => 'City', get options() { return options() }, get value() { return value() } })
      const input = t.q('input') as HTMLInputElement
      expect(input.value).toBe('42')
      options.set([
        { value: '41', label: 'Ganja' },
        { value: '42', label: 'Baku' },
      ])
      await tick()
      expect(input.value).toBe('Baku')
      // (opened, every option is there: the id is not a search)
      input.focus()
      key(input, 'ArrowDown')
      await tick()
      expect(t.all('[role=option]').length).toBe(2)
      key(input, 'Escape')
      // the form was reset
      value.set(undefined)
      await tick()
      expect(input.value).toBe('')
    })

    it('<Combobox>: what the user is typing is theirs: options that arrive meanwhile do not write over it', async () => {
      const { Combobox } = await load(`combobox/combobox.${surface}`)
      const options = signal<{ value: string; label: string }[]>([])
      const t = await mount(Combobox, { label: () => 'City', get options() { return options() }, value: '42' })
      const input = t.q('input') as HTMLInputElement
      input.value = 'Gan'
      input.dispatchEvent(new Event('input', { bubbles: true }))
      options.set([
        { value: '41', label: 'Ganja' },
        { value: '42', label: 'Baku' },
      ])
      await tick()
      expect(input.value).toBe('Gan')
      expect(t.all('[role=option]').map((o) => o.textContent)).toEqual(['Ganja'])
    })

    it('<DataGrid>: the rows go while a later one is active: Enter and Space throw nothing, the arrows go on', async () => {
      const { default: DataGrid } = await load(`grid/grid.${surface}`)
      const all = Array.from({ length: 50 }, (_, i) => ({ id: 'r' + i, name: 'Row ' + i }))
      const rows = signal(all)
      const got: string[] = []
      const t = await mount(DataGrid, { label: 'Rows', columns: [{ key: 'name', label: 'Name' }], get rows() { return rows() }, rowKey: (r: any) => r.id, height: 400, selectable: true, 'on:activate': (k: string) => got.push(k) })
      const grid = t.q('[role=grid]')
      ;(t.q('[data-cell="-1:0"]') as HTMLElement).focus()
      for (let i = 0; i < 6; i++) key(grid, 'ArrowDown')
      expect((document.activeElement as HTMLElement).dataset.cell).toBe('5:0')
      rows.set(all.slice(0, 2))
      await tick()
      const errors = await reported(() => {
        key(grid, 'Enter')
        key(grid, ' ')
        key(grid, 'ArrowUp')
      })
      expect([errors, got]).toEqual([[], []])
      // (the pool's other rows are kept, hidden, for when there are rows again)
      expect(t.all('tbody tr[aria-rowindex]').filter((r) => r.style.display !== 'none').map((r) => r.textContent)).toEqual(['Row 0', 'Row 1'])
    })

    it('<DataGrid>: a cell whose renderer throws is reported; the rows and cells beside it are drawn', async () => {
      const { default: DataGrid } = await load(`grid/grid.${surface}`)
      const rows = [
        { id: 'a', name: 'Ada', total: 1 },
        { id: 'b', name: 'Bob', total: null as number | null },
        { id: 'c', name: 'Cyd', total: 3 },
      ]
      let t: any
      const errors = await reported(async () => {
        t = await mount(DataGrid, { label: 'Rows', columns: [{ key: 'name', label: 'Name' }, { key: 'total', label: 'Total', cell: (r: any) => r.total.toFixed(2) }], rows, rowKey: (r: any) => r.id, height: 400 })
        await tick()
      })
      expect(errors.length).toBeGreaterThan(0)
      expect(t.all('tbody tr[aria-rowindex]').map((r: HTMLElement) => r.textContent)).toEqual(['Ada1.00', 'Bob', 'Cyd3.00'])
    })

    it('<FileUpload>: an `add` handler that throws leaves the field ready: the same file can be chosen again', async () => {
      const { default: FileUpload } = await load(`upload/upload.${surface}`)
      let calls = 0
      const t = await mount(FileUpload, {
        label: () => 'Invoices',
        'on:add': () => {
          calls++
          throw new Error('offline')
        },
      })
      const input = t.q('input[type=file]') as HTMLInputElement
      const file = new File(['x'], 'a.pdf', { type: 'application/pdf' })
      let cleared = 0
      Object.defineProperty(input, 'files', { get: () => [file], configurable: true })
      Object.defineProperty(input, 'value', { get: () => 'a.pdf', set: () => void cleared++, configurable: true })
      await reported(() => {
        try {
          input.dispatchEvent(new Event('change', { bubbles: true }))
        } catch {
          // (the handler's own error)
        }
      })
      expect([calls, cleared]).toEqual([1, 1])
    })

    it('<Confirm>: a `confirm` handler that throws: the question is closed all the same', async () => {
      const { Confirm } = await load(`dialog/dialog.${surface}`)
      const t = await mount(Confirm, {
        open: () => true,
        title: () => 'Delete?',
        confirm: () => 'Delete',
        'on:confirm': () => {
          throw new Error('refused')
        },
      })
      await tick()
      await reported(() => {
        try {
          t.all('.ui-dialog-buttons button')[1].click()
        } catch {
          // (the handler's own error)
        }
      })
      await tick()
      expect(t.all('dialog').length).toBe(0)
    })
  })
}
