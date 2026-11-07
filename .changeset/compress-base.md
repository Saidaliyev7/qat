---
'@qatjs/toolchain': minor
'@qatjs/compiler': minor
---

`qatjs compress --base <path>` (or `package.json#qat.base`): the app serves from a subdirectory. Every URL the build writes is under the base, or relative with `--base ./`. The route table is prefixed at compile time, so the router does not grow. `import.meta.env.BASE_URL` gives the base, and `qatjs preview` serves a build under its base.
