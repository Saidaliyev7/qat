// SPDX-License-Identifier: MIT
/** an edge's kind */
export type EdgeKind = 'reads' | 'writes' | 'calls' | 'renders' | 'catches' | 'imports' | 'emits' | 'provides' | 'chunk'
/** a node: `id` is `<path from the app>#<declaration>`; `in` is what declares it */
export interface GraphNode {
  id: string
  kind: string
  in?: string
  /** [line, col, endLine, endCol] in the source (`.qx` or `.tsx`); absent in route slices */
  span?: number[]
  /** signals: boolean, union members, null | non-null, load and form states; or 'opaque' */
  domain?: string[] | 'opaque'
  /** handlers, effects, actions: what the body assigns */
  writes?: string[]
  /** handlers, effects, actions: the loads, forms, actions and events the body calls */
  calls?: string[]
  [k: string]: unknown
}
export type GraphEdge = [string, EdgeKind, string]

export declare class Graph {
  constructor(data: { name?: string; slice?: string; counts?: { nodes: number; edges: number }; modules?: string[]; nodes: GraphNode[]; edges: GraphEdge[] })
  readonly name: string | undefined
  readonly slice: string | undefined
  readonly counts: { nodes: number; edges: number } | undefined
  readonly modules: string[] | undefined
  readonly nodes: GraphNode[]
  readonly edges: GraphEdge[]
  /** a node by its id */
  node(id: string): GraphNode | undefined
  /** nodes a short name may mean (`checkout.items`, `Cart`, `/checkout`) */
  find(q: string, kind?: string): GraphNode[]
  /** what `id` declares, directly */
  children(id: string): GraphNode[]
  /** `id` and everything declared below it */
  within(id: string): string[]
  out(id: string, kind?: EdgeKind): GraphEdge[]
  in(id: string, kind?: EdgeKind): GraphEdge[]
  /** what reads `id` (or anything declared in it) */
  readers(id: string): string[]
  /** what writes `id` (or anything declared in it) */
  writers(id: string): string[]
  /** everything reachable from `id` along the edges and down into declarations */
  reach(id: string, o?: { kinds?: EdgeKind[]; direction?: 'out' | 'in'; depth?: number }): Set<string>
  toJSON(): object
}
/** read a graph.json (text or parsed); `validate: true` checks it against the `graph` schema */
export declare function readGraph(json: string | object, o?: { validate?: boolean }): Graph
/** what changed between two graphs, by id */
export declare function diff(
  a: Graph,
  b: Graph,
): { nodes: { added: string[]; removed: string[]; changed: { id: string; fields: string[] }[] }; edges: { added: GraphEdge[]; removed: GraphEdge[] } }
/** one graph from a shell's and its remotes' (a remote's ids get its name) */
export declare function merge(...graphs: Graph[]): Graph
