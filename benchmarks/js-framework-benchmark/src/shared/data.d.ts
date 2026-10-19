/** krausest's row generator: `count` rows `{ id, label }`, the label wrapped by `wrap` (e.g. `signal`). */
export declare function buildData<L>(count: number, wrap: (label: string) => L): { id: number; label: L }[]
