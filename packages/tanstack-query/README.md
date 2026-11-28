# @qatjs/tanstack-query

TanStack Query's QueryClient as the cache of a Qat load: `query()` has load's shape (loading, data, error, reload, mutate) and keeps its data in the app's QueryClient, shared with the code that already uses it.

Part of [Qat](https://github.com/Saidaliyev7/qat), a frontend framework in which a component function runs once and updates go
straight to the DOM nodes that depend on them. A new app has every package it needs:
`npm create qatjs@next my-app`.

## Install

```sh
npm install @qatjs/tanstack-query@next
```

## Documentation

- [docs/load.md](https://github.com/Saidaliyev7/qat/blob/main/docs/load.md)

MIT licensed.
