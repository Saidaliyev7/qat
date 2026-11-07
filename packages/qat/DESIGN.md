# qat runtime — design

## Reactive graph

Node kinds: **signal** (source), **computed** (source + observer, lazy) and two eager observers:
**effect** (user code; a returned function is its cleanup) and **render effect** (runtime binders and
blocks; the returned value is handed back as `prev` on the next run, so a binder needs one closure
and no extra state). Every observer has a `state`: `CLEAN 0 · CHECK 1 · DIRTY 2 · DISPOSED 3`.

**Tracking.** A global `Listener` is the observer currently running. Reading a signal/computed while
`Listener` is set links the two in both directions. Links are stored as parallel arrays with
*slots* (`sources/sourceSlots` on the observer, `observers/observerSlots` on the source), so
unlinking is O(1) swap-remove. Arrays start as literals (`[x]`) so V8 does not over-allocate.
Before an observer re-runs, all its links are dropped; the run re-creates exactly the links it reads
(dynamic dependencies).

**Push (mark).** Writing a signal (if `!Object.is(old, new)`) marks each direct observer `DIRTY`.
An observer that leaves `CLEAN` marks its own observers `CHECK` (recursively) and, if it is an
effect, is appended to the effect queue. Marking runs no user code.

**Pull (update).** `update(node)`: if `CHECK`, walk its sources in read order and `update` every
computed source; a computed that recomputes to a *new* value marks its observers `DIRTY`, which
stops the walk. If the node ends up `DIRTY` it re-runs; otherwise it returns to `CLEAN` without
running. Reading a computed calls `update` first, so computeds are lazy and recompute at most once
per change (glitch-free: nothing ever sees a half-updated graph).

**Flush.** Writes outside `batch` flush synchronously; `batch` defers the flush to its end. The
flush drains the queue in order. Before running a queued effect, its stale *ancestors* in the
ownership tree are updated top-down (`runTop`), so a `{if}` block that is about to dispose its
branch runs before the effects inside the branch; disposed effects are skipped.

**Tagging (B1).** `signal()` and `computed()` accessors carry `SIG` (`Symbol.for('qat.sig')`).
Compiled code reads locally declared state as `x()` and anything else in a reactive position as
`u(x)`, which calls tagged functions and returns everything else; no types are needed.

**Deep state (B4).** `deep(v)` wraps plain objects, arrays, Maps and Sets in a Proxy cached per raw
object. Each (raw object, key) pair gets a lazily created signal node; reads track it, writes
`Object.is`-compare and notify it, plus a key-set node for structural changes (iteration, `size`,
`length`). Collections are proxied through instrumented methods bound to the raw target; values
come out deep. `raw(p)` returns the target.

## Ownership

Every computation is also an **owner** (a subclass); each component instance, block branch and list
row is a plain owner. `root()` creates an owner that keeps a pointer to its parent (for context and
error lookup) but is not in the parent's `owned` list, so it lives until its own `dispose`.
An owner records its parent, its children (`owned`), its `cleanups` and an optional context map.
Re-running a computation first disposes everything it owns and runs its cleanups. Disposal runs
children in reverse creation order (deepest first), then the owner's own cleanups in reverse
registration order, then unlinks it from the graph and sets `DISPOSED`.

A `branch` builds each branch in an owner attached to its render effect, so switching (a re-run)
disposes the old branch automatically. List rows are owner subclasses that also carry the row's key
and first/last node; their `owner` pointer is the list's effect (so context lookup, error routing
and `runTop` see the right ancestors) but they are *not* in its `owned` list — the list disposes
them itself, keeping row removal O(1). `keep` branches and `{try}` content use detached owners the
same way, so they survive their block's effect re-running.

Context (`provide`/`inject`) and error boundaries are lookups up the `owner` chain.

## Lifecycle

`component()` gives each instance an owner and a private mount-hook list, runs setup untracked
exactly once, then appends its hooks to the *mount scope* after its children's hooks (children
finish setup first), giving `child mount → parent mount`. User `effect`s created during setup are
deferred to the same scope and run after all mounts. Whoever inserts nodes into the document
(`render`, a block update) opens the scope around *create + insert* and flushes it synchronously
right after insertion — i.e. before the browser can paint. Node binders (`attr`, `prop`, …) are
internal render effects that run immediately so the DOM is complete before insertion.

## DOM

Compiled output only calls public runtime functions; every DOM mutation goes through a swappable
`Renderer` object (DOM-shaped nodes: `firstChild/nextSibling/parentNode`). Dynamic content lives
in a *range* `[start, …content, end]` of sibling marker text nodes, built inside a fragment so the
markers are siblings before attachment; content is cleared by walking start → end, so ranges nest
at any depth, including component roots. A function in content position is reactive content.
Only `list` diffs: common prefix/suffix and end swaps first, then a key map plus longest increasing
subsequence over the remaining window; new rows are created in order and placed back to front.
Everything else replaces. `keep` parks a branch's nodes in a fragment. Delegated events are one
document listener per type walking `composedPath()`; handlers live on the node as `$$type`.

## Units (core trimming)

The core is a union of removable units, one module each behind the internal shapes above
(`template`, `insert`, `R`, the binders): `reactive`, `renderer`, `template`, `content` (ranges,
`insert`, `dynamic`) and `render` serve every app; `bind` (`attr`/`prop`/`toggleClass`/`style`),
`events` (`on`), `branch`, `list` + `lis` and `selector` only the apps that call them.
`units.json` is the catalogue. A unit that is a set of exports drops out by tree shaking; an
algorithm inside a module that stays sits behind a build-time flag (`__QAT_*__`, `src/flags.ts`):
the renderer's method per binder, the delegation table and dispatcher, direct listeners, SVG
templates, `{for}` item and index accessors, `transition:` leave hooks, the boundary handler
lookup. `dist/` and `dist/min/` define every flag at its full value, so they fold away (the full
core); `dist/units/` leaves them free, and `qatjs compress` defines them from what the app's compiled
modules call. There is no second runtime: a trimmed core is the same modules, constants folded.
