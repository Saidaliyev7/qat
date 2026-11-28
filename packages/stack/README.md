# @qatjs/stack

An error's stack, source-mapped to the .qx line: frames from V8, Firefox and Safari stacks, read through each script's source map (qatjs dev's inline maps, qatjs compress --sourcemap); what @qatjs/report-sentry and @qatjs/report-otel send.

Part of [Qat](https://github.com/Saidaliyev7/qat), a frontend framework in which a component function runs once and updates go
straight to the DOM nodes that depend on them. A new app has every package it needs:
`npm create qatjs@next my-app`.

## Install

```sh
npm install @qatjs/stack@next
```

## Documentation

- [docs/debug.md](https://github.com/Saidaliyev7/qat/blob/main/docs/debug.md)

MIT licensed.
