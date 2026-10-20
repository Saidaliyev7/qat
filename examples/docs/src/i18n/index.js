// The UI chrome's words (sidebar labels, the search box, buttons) in English and Azerbaijani; the
// content stays English. `t` is the current dictionary: in .qx, `{t.search.label}` follows the
// language switch. `fmt('{n} results', { n })` fills the placeholders.
import { computed } from 'qat'
import { prefs } from '../stores/prefs.js'
import az from './az.json'
import en from './en.json'

export const dictionaries = { en, az }

export const t = computed(() => dictionaries[prefs.lang()] ?? en)

export const fmt = (text, values) => text.replace(/\{(\w+)\}/g, (m, k) => (k in values ? String(values[k]) : m))
