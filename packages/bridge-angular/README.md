# @qatjs/bridge-angular

Angular in a Qat app: a standalone component inside the Qat tree (island: zoneless, props as inputs, outputs as CustomEvent, children projected, bind:value as model() or a ControlValueAccessor), and Angular remotes in a Qat shell (@angular/elements behind the bridge contract).

Part of [Qat](https://github.com/Saidaliyev7/qat), a frontend framework in which a component function runs once and updates go
straight to the DOM nodes that depend on them. A new app has every package it needs:
`npm create qatjs@next my-app`.

## Install

```sh
npm install @qatjs/bridge-angular@next
```

## Documentation

- [docs/federation.md](https://github.com/Saidaliyev7/qat/blob/main/docs/federation.md)

MIT licensed.
