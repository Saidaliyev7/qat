Run `pnpm changeset` to describe a change to a published package; `pnpm changeset version` bumps
versions and writes changelogs.

- **One version for all.** `qat`, every `@qat/*` package and `create-qat` are one `fixed` group:
  a changeset on any of them moves all of them. Private packages (examples, benchmarks) are not
  versioned.
- **Prerelease mode, tag `next`** (`pre.json`). The tree is at `0.9.0-next.0` (set by hand for the
  first prerelease, see CHANGELOG.md); the next `pnpm changeset version` writes `0.9.0-next.1`.
  `pnpm changeset pre exit` before the first stable release.
- **Never `changeset publish`.** Publishing is the owner's step: `.github/workflows/release.yml`
  run by hand with `publish` (it packs with `scripts/release-pack.mjs`, checks the tarballs with
  `scripts/release-verify.mjs`, then `npm publish --provenance --tag next`). Nothing here
  publishes, and the repository has no script that calls `changeset publish`.
