// The visitor's preferences: the theme ('system' follows prefers-color-scheme) and the UI language.
// Kept in localStorage under qat:prefs (index.html reads the theme from there before the first paint).
import { store } from '@qat/store'

export const THEMES = ['system', 'light', 'dark']
export const LANGS = ['en', 'az']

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
