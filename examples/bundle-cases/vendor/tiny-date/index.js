// tiny-date: format(date, pattern, locale = 'en'). The tokens: yyyy, MM, dd (numbers), MMMM, MMM
// (month names), EEEE, EEE (day names). The names live in one table per locale; qat.shake.json tells
// `qatjs compress` which calls need them, and the flags below gate them (unbuilt, every flag is on).
import en from './names/en.js'
import az from './names/az.js'
import de from './names/de.js'

const NAMES = typeof __TINY_DATE_NAMES__ === 'undefined' || __TINY_DATE_NAMES__
const AZ = typeof __TINY_DATE_AZ__ === 'undefined' || __TINY_DATE_AZ__
const DE = typeof __TINY_DATE_DE__ === 'undefined' || __TINY_DATE_DE__

/** @type {Record<string, { months: string[], days: string[] } | null>} */
const TABLES = { en: NAMES ? en : null, az: NAMES && AZ ? az : null, de: NAMES && DE ? de : null }

const pad = (n) => String(n).padStart(2, '0')

/** the names of `locale` (English when that locale's were not built) */
const names = (locale) => TABLES[locale] ?? TABLES.en

/** a month's name: monthName(0, 'az') → 'Yanvar' */
export function monthName(month, locale = 'en') {
  return names(locale)?.months[month] ?? pad(month + 1)
}

/** format(new Date(2026, 9, 21), 'd MMMM yyyy', 'az') → '21 Oktyabr 2026' */
export function format(date, pattern, locale = 'en') {
  const d = new Date(date)
  const n = names(locale)
  return pattern.replace(/yyyy|MMMM|MMM|MM|dd|d|EEEE|EEE/g, (tok) => {
    if (tok === 'yyyy') return String(d.getFullYear())
    if (tok === 'MM') return pad(d.getMonth() + 1)
    if (tok === 'dd') return pad(d.getDate())
    if (tok === 'd') return String(d.getDate())
    if (!n) return tok.startsWith('M') ? pad(d.getMonth() + 1) : String(d.getDay())
    if (tok === 'MMMM') return n.months[d.getMonth()]
    if (tok === 'MMM') return n.months[d.getMonth()].slice(0, 3)
    return tok === 'EEEE' ? n.days[d.getDay()] : n.days[d.getDay()].slice(0, 3)
  })
}
