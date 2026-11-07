// size-limit entry: what a typical app ships, every first-party runtime package it can use together
// (DECISIONS D3: ≤ 15 kB). Opt-in packages (@qatjs/vitals, @qatjs/resume, @qatjs/form/offline, …) are
// outside it: each has its own budget and is reported apart, like the bridges (D165).
export * from './qat-all.js'
export * from '../../packages/router/dist/min/index.js'
export * from '../../packages/store/dist/min/index.js'
export * as load from '../../packages/load/dist/min/index.js'
export * as form from '../../packages/form/dist/min/index.js'
export * as head from '../../packages/head/dist/min/index.js'
export * as federate from '../../packages/federate/dist/min/index.js'
