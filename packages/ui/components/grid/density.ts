// density() (DataGrid option, Phase 11a A2): a "Compact rows" toggle above the grid (aria-pressed):
// rows of 44 px or 36; the grid's virtual window follows the row height.
//   <DataGrid use={[density()]} … />
import { el } from './dom.ts'
import type { GridOption } from './types.ts'

export function density<T = any>(o: { label?: string } = {}): GridOption<T> {
  return {
    bar: (api) =>
      el('<button type="button" class="ui-button ui-button-secondary ui-size-sm"></button>', { click: () => api.density.set(api.density() === 'compact' ? 'comfortable' : 'compact') }, o.label ?? 'Compact rows', {
        'aria-pressed': () => String(api.density() === 'compact'),
      }),
  }
}
