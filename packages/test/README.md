# @qatjs/test

qat/test: reactive-graph tests (which bound nodes an action updated, how many effects ran) golden state tests and state exploration (explore(): the event orders that break an invariant()), in Vitest with happy-dom. Never shipped to a browser.

Part of [Qat](https://github.com/Saidaliyev7/qat), a frontend framework in which a component function runs once and updates go
straight to the DOM nodes that depend on them. A new app has every package it needs:
`npm create qatjs@next my-app`.

## Install

```sh
npm install @qatjs/test@next
```

## Documentation

- [docs/testing.md](https://github.com/Saidaliyev7/qat/blob/main/docs/testing.md)

MIT licensed.
