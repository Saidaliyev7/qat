# RFCs

An RFC (request for comments) is how a large change is proposed and agreed before it is built.
[GOVERNANCE.md](../GOVERNANCE.md) says who decides; this page says how.

## When one is needed

- a new package or entry point;
- a change to the public API, the `.qx` language, or runtime semantics;
- a budget raised, or a frozen package changed;
- anything that breaks a user's code: it also needs its upgrade-ledger entry and codemod.

A fix, a refactor that changes no behavior, a test or a docs page needs none: a pull request is
enough.

## How

1. Copy [0000-template.md](0000-template.md) to `rfcs/0000-<short-name>.md`, fill it in, and open a
   pull request with status **proposed**.
2. Discussion happens on the pull request. The text changes as the discussion does; the history
   is the pull request's.
3. The owner (later, the maintainers: GOVERNANCE.md) accepts or declines it. On acceptance, it
   gets the next number (the file is renamed `NNNN-<short-name>.md`) and status **accepted**, and is
   merged. A declined RFC is merged too, with status **declined** and the reason, so the question
   is not asked again without a new argument.
4. The work that carries it out records its decisions in DECISIONS.md, each naming the RFC. The
   RFC links them back, and its status becomes **implemented** when the last one lands.

## Statuses

| status | means |
|---|---|
| proposed | open for discussion: a pull request |
| accepted | agreed; being built |
| implemented | built: the DECISIONS.md entries it links are in |
| declined | not taken, with the reason |
| withdrawn | its author took it back |
| superseded | a later RFC replaced it (named) |

## Index

| # | title | status |
|---|---|---|
| [0001](0001-live-version-transition.md) | Live version transition | implemented |
