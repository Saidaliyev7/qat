// qat test's setup file (the plugin adds it): the app's catalogs (locales/, compiled by the plugin
// in Node) answer qat/i18n's requests, before any test imports a component.
import { messages } from './index.js'

const catalogs = /** @type {any} */ (globalThis).__QAT_TEST_CATALOGS__
if (catalogs) messages(catalogs)
