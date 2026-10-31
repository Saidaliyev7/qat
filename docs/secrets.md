# Secrets

A secret is a value that must not leave the user's own view: a session token, a card number, a
private note. Mark it with `secret()`. From then on the compiler follows it, and every place it would
leave the view is a compile error with the path it took.

```js
// src/session.js
import { secret } from 'qat/secret'

export const token = secret(sessionStorage.getItem('session') ?? 'guest')
```

```js
// src/backend.js
import { reveal } from 'qat/secret'
import { token } from './session.js'

// the one place it goes: the app's own API, revealed there
export const headers = () => ({ authorization: 'Bearer ' + reveal(token) })
```

`reveal(s)` is the only way back to the value. `qat check` lists each reveal as `QX-SECRET-REVEALED`
(info), so every place a secret leaves is written down and can be found.

## What follows a secret

The compiler tracks where a value came from, not what it is called. A secret's derived values are
secrets too:

- a property of it, or a destructured field;
- a template literal or a concatenation with it;
- an array or an object that holds it;
- what a function returns when it was given one, in this module or another;
- a closure that returns it;
- a `derived`, `state` or `load` over it;
- a prop that is given one;
- an emit's payload;
- a `provide`, and every `inject` of the same token;
- every field of a vault store (`persist: 'vault'`).

## Where it may go

In its own view: a secret may be shown in the markup (`{token}`, `title={token}`) and passed to a
child component that shows it. It may also be kept in a vault store. Every other sink is an error,
and the message carries the path the secret took, such as
`card → build() → payload → fetch()`:

| Code | The sink |
|---|---|
| `QX-SECRET-TO-SERVER` | `fetch`, `navigator.sendBeacon`, a WebSocket or EventSource, a load's request, `mutate`, a `qat api` call, `form()`, a form's `action`, a scenario's commit queue |
| `QX-SECRET-IN-SEED` | a load's data (the resume seed, snapshots), `report()`, `snapshot()`, `repro`, a replay trace |
| `QX-SECRET-IN-CACHE` | a load cached for everyone (`cache: 'static'` or a duration) |
| `QX-SECRET-IN-URL` | `href`, `src`, `navigate()`, `history.pushState`, `location`, a typed route (`to.user({ id })`), a `query()` signal |
| `QX-SECRET-LOGGED` | `console.*`, `throw` (which reaches the error adapters), `explain` |
| `QX-SECRET-IN-STORAGE` | `localStorage`, `sessionStorage`, IndexedDB, `document.cookie`, a store persisted anywhere but the vault, a cold store (a secret is never cold) |
| `QX-SECRET-IN-SYNC` | `shared()`: its initial value, a write, a push |
| `QX-SECRET-IN-SCENARIO` | a scenario's `of()`, `mutate()` target or `scoped()`: a secret cannot be branched |

`qat check` and `qat compress` both report them. `qat compress` stops before it writes anything.

## What is verified, and what is not

| Verified: followed, then checked at each sink | Not verified: `QX-SECRET-ESCAPES-UNCHECKED` (a warning; an error with `--strict-secrets`) |
|---|---|
| the app's own modules (`.qx`, `.tsx`, `.js`, `.ts`) and the imports between them | a function from a package (`node_modules`), or an unknown global |
| a function's parameters and what it returns (a parameter that is ever given a secret is one) | `as any` (its type no longer says secret) |
| props, emits, `provide`/`inject`, store fields, `{for}` items, `for…of` | a dynamic key on an object the app does not hold (`window[k] = s`), and a method chosen by name (`obj[m](s)`) |
| JSON, `String()`, `Object.*`, `Math.*`, `Array.*`, `encodeURIComponent` and the other pure built-ins | `eval`, `new Function`, a timer given code as a string |
| qat's own entries (`qat`, `qat/*`, `@qat/*`) | a bridged component's prop (React, Vue, Angular), or a package's component |

The analysis does not follow the order in which code runs, and it does not tell one call of a
function from another. A binding that ever holds a secret counts as one everywhere, and so does a
parameter that any call fills with one. That can report a flow that never happens (a false
positive). It does not miss one: a missed flow in the test corpus blocks a release.

## At run time

`secret()` returns a wrapper, as a second line of defense where the compiler cannot see.

- What you read from it is the value's own: `s.length`, `s.title`, `s.map(…)`.
- It prints, serializes and spreads as `[secret]`: `${s}`, `JSON.stringify(s)` and `{ ...s }`.
- A string's methods see `[secret]` too, so reveal a string before computing with it.
- Compare the revealed value, not the wrapper: a wrapper is always truthy.
- In its own view the compiler reveals it for you: what the markup shows is unwrapped there.

Devtools, `__qat.explain` and the panel show `🔒 secret`, never the value. The editor's hover shows
where it came from (`token → header`). `qat mcp` returns code and graphs, never a value.

```js
// src/card.js
import { reveal, secret } from 'qat/secret'

const card = secret({ number: '4111 1111 1111 1111', holder: 'Ada' })
JSON.stringify({ card }) // '{"card":"[secret]"}'
reveal(card).number // '4111 1111 1111 1111'
```

Vault stores keep secrets device-encrypted, server-blind: see [Vault](vault.md).
