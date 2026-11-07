// `@qatjs/federate` in an edge build (both targets, D207): `@qatjs/server/federate`, with
// `remote(…, { ssr: 'import' })` mounted as a remote without `ssr`. Workers refuse code loaded from
// a string (`import('data:…')`, `new Function`) under every flag, so the remote's server entry can
// never run there: the build decides it once (QX-EDGE-NO-EVAL) instead of every request fetching
// the entry to fail. The browser resolves such a remote, as it does any client route.
// `ssr: 'fragment'` is unchanged: it needs only `fetch`.
import { remote as serverRemote } from '@qatjs/server/federate'

export * from '@qatjs/server/federate'

/** @type {typeof serverRemote} */
export const remote = (name, path, o = {}) => serverRemote(name, path, o.ssr === 'import' ? { ...o, ssr: undefined } : o)
