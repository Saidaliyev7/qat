# Governance

How decisions about Qat are made, who makes them, and how that changes.

## Today: one owner

Qat has one owner, who maintains this repository. The owner decides:

- what is built, and in which phase;
- the budgets: sizes, speed, and which packages are frozen;
- what is published, and when. Nothing is published without the owner running the release
  workflow ([RELEASING](.changeset/README.md)).

Contributors propose; the owner accepts, changes or declines. A decision is final when it is
recorded in [DECISIONS.md](DECISIONS.md) or in an accepted [RFC](rfcs/README.md).

## Where decisions are written

- **DECISIONS.md:** every open point of the specification and how it was resolved. One entry per
  decision (`D###`), with its date, its reason and its source: the spec, the owner, or what a
  measurement or a test found. This is the project's memory; entries are appended, never
  rewritten. A later decision that changes an earlier one says so.
- **RFCs (`rfcs/`):** a change large enough to need discussion before code:
  - a new package or entry point;
  - a change to the public API, the `.qx` language or runtime semantics;
  - a budget raised;
  - anything that breaks a user's code.

  An RFC is numbered, has a status, and links the DECISIONS.md entries that carry it out. The
  process is in [rfcs/README.md](rfcs/README.md).
- **The upgrade ledger (`packages/toolchain/upgrade-ledger.json`):** every change a user has to
  adapt to. **No breaking change ships without its ledger entry and its codemod**, and CI holds the
  public surface (`packages/toolchain/surface.json`, and each name's type in `surface-types.json`):
  a pull request that removes an exported name, or changes its signature, fails unless the ledger
  lists it (D299, D309).

## Rules a decision cannot skip

1. The layer order: runtime → router/store/load/form → federate → toolchain → bridges. A lower
   layer never imports a higher one; ESLint enforces it.
2. Budgets are measured, not argued. A budget changes only by a recorded decision, and a frozen
   package takes only changes that keep or lower its size (`pnpm size`).
3. A missed performance target is fixed in this order: an algorithm found by profiling, then
   parallelism, and native code only for a hot spot in our own code.
4. One concept, one word. A new name for an existing concept needs an RFC.
5. Security reports follow [SECURITY.md](SECURITY.md), never a public issue.

## How this changes

- **A second maintainer:** when someone has landed sustained work in an area (for example
  six months of reviewed pull requests in a package), the owner may make them a maintainer of
  that area. Maintainers review and merge in their area. Decisions inside an area are theirs; an
  RFC needs the owner's approval.
- **Three or more maintainers:** decisions are made by maintainers' consensus. A disagreement
  that does not resolve goes to a vote of the maintainers, where the owner breaks a tie. The owner
  keeps a veto over publishing and licensing.
- **The owner steps back:** the owner names a successor, or hands the decision to the maintainers
  as a group. The repository, the npm scope and the domain go with it. This file records it.

Each of these steps is a change to this file, made by pull request and recorded in DECISIONS.md.

## Conduct

Everyone in the project's spaces follows the [Code of Conduct](CODE_OF_CONDUCT.md). The owner
enforces it until there is a group of maintainers to share that duty.
