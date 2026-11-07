# 0001 — Live version transition

- **Status:** implemented
- **Author:** the owner (additions spec §6.7), built in Phase 11b
- **Date:** 2026-10-31
- **Decisions:** D300 (design, level 0), D301 (level 2: store migrations), D302 (level 1: the live
  switch)

This is the first RFC. It records, after the fact, a design agreed in the specification, so the
process has an example and the index starts with real work.

## Summary

A new deploy never breaks an open session. When it is provably safe, the session switches to the
new build in place, keeping what the user typed.

## Motivation

A deploy replaces the hashed chunks a running page still loads lazily. A user in the middle of a
checkout gets a failed import, or a reload that loses the form.

## Design

- **Level 0** (`@qatjs/core/version`, 392 B): `dist/versions.json` lists this build and the earlier ones a
  deploy keeps (`package.json#qat.retain`, 3), and their chunks stay. The page reads the file at
  navigation and when the tab comes back; a newer build sets `outdated`. `QX-DEPLOY-NO-RETENTION`
  in `qatjs preview`.
- **Level 2** (`@qatjs/store/version`): `store({ version, migrate })`. The build compares each
  persisted store with the kept builds' and stops with `QX-STORE-MIGRATION-NEEDED` when a written
  migration is needed. A saved or handed-over state is migrated before the store reads it.
- **Level 1** (`@qatjs/core/version/live`, opt-in): a live build switches a newer deploy in place when
  every changed component keeps its state signature, the runtime, routes and API contract allow
  it, and the page is quiet. Otherwise its next navigation loads the newer build.

## What it breaks

Nothing. Every part is opt-in, except the versions file and the retention, which change only
what `dist/` holds.

## Alternatives

Forced reloads, and service-worker version pinning, were not chosen: one loses the session's
state, the other is tied to `--pwa`. Rewriting chunks in the browser was not chosen either: it
needs blob URLs, which a strict CSP blocks. So the build writes the variants a switch imports.

## Unresolved questions

Carried over: a live switch for server-rendered routes, a switch per federated remote, and an
explicit pin option.
