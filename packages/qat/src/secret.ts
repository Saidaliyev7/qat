// SPDX-License-Identifier: MIT
/**
 * `@qatjs/core/secret` (Phase 13.1, D318): a value that must not leave the user's own view. The compiler
 * tracks where it flows — every value derived from a secret is one — and a flow to the server, a
 * seed, a cache, a URL, a log, storage or sync is a compile error with its path (`qatjs check`,
 * `qatjs compress`). `reveal(s)` is the only way out, and a visible one (QX-SECRET-REVEALED).
 *
 * At run time a secret is a wrapper: what is read from it is the value's own (`s.length`,
 * `s.title`, `s.map(…)`), but it prints, serializes and spreads as `[secret]` — when the compiler's
 * view is incomplete, what leaks is that word. Shown in its own view (`{s}` in the markup), it is
 * revealed there, by the compiler.
 * @example const token = secret(sessionStorage.getItem('token')); fetch('/api/me', { headers: { authorization: 'Bearer ' + reveal(token) } })
 */
// (built apart: it shares no code with the core's split and must not move its bytes)

declare const brand: unique symbol
/** a value marked secret: only `reveal` turns it back into a `T` */
export type Secret<T> = { readonly [brand]: T } & (T extends object ? { readonly [K in keyof T]: Secret<T[K]> } : unknown)

const S = Symbol()
/** what prints or serializes it: each says `[secret]` */
const H = { toString: 1, toJSON: 1, valueOf: 1, [Symbol.toPrimitive]: 1 }

/**
 * mark `value` secret. Nothing of the value is enumerated, spread or serialized: the wrapper's own
 * keys are only the four above. A method runs on the wrapper, so an array's and an object's work
 * (they read through it); a string's sees `[secret]` — reveal it to compute with it.
 */
export const secret = <T>(value: T): Secret<T> =>
  // (`has`: an array's own methods — map, filter, forEach — ask whether each index is there before
  // they read it; the security exception of D324, 13 B)
  new Proxy(H, { get: (h, k) => (k == S ? value : k in h ? () => '[secret]' : (value as any)?.[k]), has: (h, k) => k in Object(value) }) as unknown as Secret<T>

/** the value behind a secret (anything else as it is): the only exit, and the compiler says where */
export const reveal = <T>(s: Secret<T> | T): T => ((s as any)?.[S] ?? s) as T
