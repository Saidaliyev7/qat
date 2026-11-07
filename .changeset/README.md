Run `pnpm changeset` to describe a change to a published package; `pnpm changeset version` bumps
versions and writes changelogs.

- **One version for all.** `qat`, every `@qatjs/*` package and `create-qatjs` are one `fixed` group:
  a changeset on any of them moves all of them. Private packages (examples, benchmarks) are not
  versioned.
- **Two channels.** `next`: prereleases, `0.9.0-rc.N`, published under the npm dist-tag `next`.
  `stable`: releases, `0.9.0` and on, under `latest`. The repository is in Changesets' prerelease
  mode with the tag `rc` (`pre.json`, its initial versions those of `0.9.0-rc.2`, D299, D303), so
  `pnpm changeset version` writes the next `0.9.0-rc.N`. `pnpm changeset pre exit`, then
  `pnpm changeset version`, makes the first stable `0.9.0`; `pnpm changeset pre enter rc` starts the
  next prerelease line.
- **A minor starts:** `node scripts/docs/archive-docs.mjs <the minor that ends>` keeps its docs
  (the site serves them at `/v/<minor>/…`, beside the current ones); a breaking change has its
  `qatjs upgrade` codemod and ledger entry (GOVERNANCE.md).
- **Never `changeset publish`.** Publishing is the owner's step: `.github/workflows/release.yml`
  run by hand with `publish` (it packs with `scripts/release-pack.mjs`, checks the tarballs with
  `scripts/release-verify.mjs`, then `npm publish --provenance --tag next`). Nothing here
  publishes, and the repository has no script that calls `changeset publish`.
