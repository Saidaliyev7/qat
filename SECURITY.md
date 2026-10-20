# Security policy

## Reporting a vulnerability

Write to **`security@<domain-tbd>`** (a placeholder: the address is set before the first
publish). Do not open a public issue, pull request or discussion for a vulnerability.

Please send:

- the affected package(s) and version(s) (`npm ls qat @qat/*`), and the browser or Node version
- what an attacker can do, and under which conditions
- the smallest reproduction you have: a `.qx`/`.tsx` component, the compiled output
  (`qat check --json` or `npx qat compress`), or the steps against `qat dev`/`qat preview`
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
| 0.9.x (`next` prereleases) | yes: fixes land in the next `0.9.0-next.N` |
| < 0.9 (`0.0.0`, unreleased development builds) | no |

Until 1.0, only the latest prerelease receives fixes.

## Scope

What Qat guarantees — values are never markup, `innerHTML={…}` is the one HTML path,
`javascript:`/`vbscript:` URLs are refused, CSP-compatible output with SRI, `csp.json` and
`audit.json` — and where each guarantee is tested is in [docs/security.md](./docs/security.md). A
way around one of those guarantees is a vulnerability. `innerHTML={…}` with untrusted markup, the
raw runtime API used by hand (`attr()` does not check URLs), and the dev server (`qat dev` is for
your machine, not for the network) are documented limits, not vulnerabilities.
