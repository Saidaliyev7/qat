# Case study: {{site}}

*Measured on {{date}} with Qat {{qat}}, by `benchmarks/case-study/measure.mjs`. Aggregate numbers
only: [PRIVACY.md](PRIVACY.md) says what was read and what was not.*

## The app

(What it is, who uses it, how big it is: routes, components, lines. What it was built with
before, if it was migrated, and how: `qatjs migrate`, by hand, or new.)

## What each route loads

The build's own numbers: each route's first-load JavaScript (gzip) and its chunks, from the build
(`qatjs budget`). The field's: p75 over {{window}} from the app's own `@qatjs/vitals` endpoint
({{field}}).

{{routes}}

## Lighthouse

Each route of the deployed site, Lighthouse's mobile profile (Moto G Power, slow 4G, 4× CPU).

{{lighthouse}}

## Devices

From the app's own counter: counts per device class, nothing else.

{{devices}}

## What changed, and what it cost

(Before and after, where there is a before. What was slow or large, and what fixed it: a route
split, `mode: 'auto'`, a virtual list. What Qat did not do well for this app, said as plainly as
what it did.)

## How to reproduce

```sh
node benchmarks/case-study/measure.mjs --app <the app> --site {{site}} --endpoint /vitals --devices /counters/devices --lighthouse
```
