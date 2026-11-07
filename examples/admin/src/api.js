// What the browser asks the backend: an order's status changed. The answer is the order's new state;
// here it comes after a moment, as a network's would. A rejection is a status the backend refused.
import { reveal, secret } from '@qatjs/core/secret'

/**
 * the admin's credentials for the backend (13.1: a secret — sent only in this one request's
 * authorization header, revealed there)
 */
/** @type {import('@qatjs/core/secret').Secret<string> | undefined} */
let auth
// (read at the first request, in the browser: this module also runs on the server)
const credentials = () => (auth ??= secret(sessionStorage.getItem('kassa:auth') ?? 'admin-demo'))
/** the request, as a backend would take it: here it answers after a moment, as a network would */
const send = (/** @type {{ id: string, status: string }} */ body, /** @type {Record<string, string>} */ headers) => new Promise((ok) => setTimeout(() => ok({ status: body.status, by: headers.authorization ? 'admin' : null }), 120))

/** @param {string} id @param {import('./data.js').Status} status */
export const setStatus = (id, status) => send({ id, status }, { authorization: 'Bearer ' + reveal(credentials()) })
