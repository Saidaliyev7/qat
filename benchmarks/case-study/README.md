# The flagship case study: the measurement kit

Prepared in Phase 11b (B5, D305), before there is an app to study: when the owner names a real
production application, `measure.mjs` collects its numbers and `TEMPLATE.md` becomes the study.
Until then, nothing here is a result.

```sh
node benchmarks/case-study/measure.mjs --app <the app's directory, built> --site <its URL> \
  --endpoint /vitals --devices /counters/devices --lighthouse
```

- **Bundle per route:** `qatjs budget --json` on the app's build.
- **Field vitals p75:** the app's own `@qatjs/vitals` endpoint (docs/vitals.md), over `--window`.
- **Device split:** the app's own counter, counts per device class only.
- **Lighthouse per route:** the deployed site, mobile profile (`--lighthouse`).

It writes `results/<site>-<date>.json` and `.md`. What is read and what is not:
[PRIVACY.md](PRIVACY.md).
