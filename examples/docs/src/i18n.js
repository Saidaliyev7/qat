// The UI chrome's words come from qat/i18n (locales/en.json, locales/az.json; the content stays
// English). The language is the visitor's preference (prefs.lang), applied to qat/i18n's locale.
import { effect, root } from 'qat'
import { setLocale, t } from 'qat/i18n'
import { prefs } from './stores/prefs.js'

/** a page's name in the active language, or its own title when the catalog has none */
export const pageName = (slug, title) => {
  const k = `nav.${slug}`
  const v = t(k)
  return v === k ? title : v
}

// (the preference is the source: a switch, or the visitor's saved choice when the page resumes;
// the page's own language stays English — only the chrome, marked lang=…, is translated)
root(() => effect(() => void setLocale(prefs.lang()).then(() => globalThis.document && (document.documentElement.lang = 'en'))))
