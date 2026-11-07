// qatjs test's setup file (the plugin adds it): the app's catalogs (locales/, compiled by the plugin
// in Node) answer @qatjs/core/i18n's requests, before any test imports a component.
import { inject } from 'vitest'
import { messages } from './index.js'

const catalogs = /** @type {any} */ (inject)(/** @type {any} */ ('qatCatalogs'))
if (catalogs) messages(catalogs)
