// The visitor's preferences: the theme ('system' follows prefers-color-scheme) and the UI language.
// Kept in localStorage under qat:prefs (index.html reads the theme from there before the first paint).
import { store } from '@qatjs/store'

export const THEMES = ['system', 'light', 'dark']
export const LANGS = ['en', 'az']

// Every route is 'static': rendered once at build, with no visitor, so the pages carry these
// defaults; each visitor's own values come from localStorage when the page resumes.
// qat-ignore QX-SERVER-GLOBAL — built once, never per request
export const prefs = store({
  name: 'prefs',
  state: { theme: 'system', lang: 'en' },
  actions: {
    /** system → light → dark → system */
    nextTheme(s) {
      s.theme = THEMES[(THEMES.indexOf(s.theme) + 1) % THEMES.length]
    },
    setLang(s, lang) {
      if (LANGS.includes(lang)) s.lang = lang
    },
  },
  persist: 'local',
})
