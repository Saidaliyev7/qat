# @qatjs/devtools

Qat's devtools core: snapshot() and restore() of the whole reactive state by program-graph id, patches, report() for bug reports (with redaction), and the action log that qatjs replay and qatjs repro turn into tests.

Part of [Qat](https://github.com/Saidaliyev7/qat), a frontend framework in which a component function runs once and updates go
straight to the DOM nodes that depend on them. A new app has every package it needs:
`npm create qatjs@next my-app`.

## Install

```sh
npm install @qatjs/devtools@next
```

## Documentation

- [docs/debug.md](https://github.com/Saidaliyev7/qat/blob/main/docs/debug.md)

MIT licensed.
