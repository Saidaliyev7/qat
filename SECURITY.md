# Security policy

## Reporting a vulnerability

Report it privately, through GitHub: this repository's **Security** tab → **Report a
vulnerability** (GitHub's private vulnerability reporting). Only the maintainers see the report,
and the fix is prepared in a private fork. If you cannot use GitHub, write to
**`security@<domain-tbd>`** (a placeholder until the domain is set before the first publish).

Do not open a public issue, pull request or discussion for a vulnerability.

Please send:

- the affected package(s) and version(s) (`npm ls qat @qatjs/*`), and the browser or Node version
- what an attacker can do, and under which conditions
- the smallest reproduction you have: a `.qx`/`.tsx` component, the compiled output
  (`qatjs check --json` or `npx qatjs compress`), or the steps against `qatjs dev`/`qatjs preview`
- whether it is already known to anyone else, and how you would like to be credited

## What happens next

| Step | Within |
|---|---|
| acknowledgement of your report | 3 working days |
| first assessment: confirmed or not, severity, affected versions | 10 working days |
| a fix or a mitigation in a release, for a confirmed report | 90 days, sooner for critical issues |

We keep you informed at each step and agree on the disclosure date with you.

## Embargo

A confirmed vulnerability stays private until a fixed release is published, or until 90 days
after the report, whichever comes first; we may ask you for a short extension if a fix is close.
If it is being exploited, we publish the advisory and a mitigation as soon as we can. The advisory
credits the reporter unless you ask us not to. Please do not disclose before the agreed date.

## Supported versions

| Version | Supported |
|---|---|
| the latest `0.9.0-rc.N` (the `next` channel) | yes: a fix ships as the next `0.9.0-rc.N` |
| an earlier `0.9.0-rc.N` | no: upgrade (`qatjs upgrade` moves the project) |
| < 0.9 (`0.0.0`, unreleased development builds) | no |

Once `stable` exists (0.9.0 on `latest`), its latest patch receives fixes too. Until 1.0, only the
latest prerelease and the latest stable release are supported.

## Scope

What Qat guarantees — values are never markup, `innerHTML={…}` is the one HTML path,
`javascript:`/`vbscript:` URLs are refused, CSP-compatible output with SRI, `csp.json` and
`audit.json` — and where each guarantee is tested is in [docs/security.md](./docs/security.md). A
way around one of those guarantees is a vulnerability. `innerHTML={…}` with untrusted markup, the
raw runtime API used by hand (`attr()` does not check URLs), and the dev server (`qatjs dev` is for
your machine, not for the network) are documented limits, not vulnerabilities.
