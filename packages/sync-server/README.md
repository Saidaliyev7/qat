# @qatjs/sync-server

The reference relay for qat/sync: rooms of operations passed between clients, onJoin auth, a per-room size cap, persistence (memory, file, Postgres), an inspector, and the seed for server rendering. It never reads what it passes.

Part of [Qat](https://github.com/Saidaliyev7/qat), a frontend framework in which a component function runs once and updates go
straight to the DOM nodes that depend on them. A new app has every package it needs:
`npm create qatjs@next my-app`.

## Install

```sh
npm install @qatjs/sync-server@next
```

## Documentation

- [docs/collaboration.md](https://github.com/Saidaliyev7/qat/blob/main/docs/collaboration.md)

MIT licensed.
