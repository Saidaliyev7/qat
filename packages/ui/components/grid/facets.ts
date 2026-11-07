// facets() (DataGrid option, Phase 11a A2): a filter menu in the headers of the columns named — each
// value of the column with how many rows have it, a checkbox each; the rows shown are those whose
// values are checked (none checked: all). The counts are 10b's delta mode: a row that changes moves
// one count, not a recount.
//   <DataGrid use={[facets({ columns: ['status', 'city'] })]} … />
import { component, computed, signal, type Computed, type QatNode, type Signal } from '@qatjs/core'
import { incremental } from '@qatjs/core/collections/delta'
import { Menu } from '../menu/menu.qx'
import { el } from './dom.ts'
import type { GridOption } from './types.ts'

const FUNNEL = '<svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4h14l-5.5 6.5V16l-3 1.5v-7L3 4z"></path></svg>'

export function facets<T = any>(o: { columns: string[] }): GridOption<T> & { chosen: Signal<Record<string, string[]>>; counts(key: string): Record<string, number> } {
  const chosen = signal<Record<string, string[]>>({})
  const groups: Record<string, Computed<Record<string, T[]>>> = {}
  const flip = (k: string, v: string) => {
    const now = chosen()[k] ?? []
    chosen.set({ ...chosen(), [k]: now.includes(v) ? now.filter((x) => x !== v) : [...now, v] })
  }
  const counts = (k: string) => Object.fromEntries(Object.entries(groups[k]?.() ?? {}).map(([v, rows]) => [v, rows.length]))
  return {
    chosen,
    counts,
    rows(src) {
      for (const k of o.columns) groups[k] = incremental<Record<string, T[]>>(src, [], [5, (r: any) => r[k]])
      return computed(() => {
        const sel = chosen()
        const keys = Object.keys(sel).filter((k) => sel[k].length)
        const rows = src()
        return keys.length ? rows.filter((r: any) => keys.every((k) => sel[k].includes(String(r[k])))) : rows
      })
    },
    head: (c) =>
      o.columns.includes(c.key)
        ? component(Menu, {
            get label() {
              return el(FUNNEL)
            },
            plain: true,
            size: 'sm',
            ariaLabel: `Filter ${c.label}`,
            get items() {
              const n = counts(c.key)
              return Object.keys(n)
                .sort()
                .map((v) => ({ label: `${v} · ${n[v]}`, checked: (chosen()[c.key] ?? []).includes(v), onSelect: () => flip(c.key, v) }))
            },
          } as any) as unknown as QatNode
        : null,
  }
}
