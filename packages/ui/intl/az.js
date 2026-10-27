// @qat/ui/intl-az: Azerbaijani for qat/ui's dates where the browser's Intl has none. Chromium ships
// a reduced ICU: it resolves `az` but answers with the root locale ("2026 M10", "Fri",
// "2026-10-23"). The dates ask this registry for what Intl lacks. The toolchain imports this module
// only when the app is configured for az (locales/az.json, or <html lang="az">) and one of its
// modules reads the registry (D241); an app can also import it itself.
const M = 'yanvar fevral mart aprel may iyun iyul avqust sentyabr oktyabr noyabr dekabr'.split(' ')
const W = 'bazar,bazar ertəsi,çərşənbə axşamı,çərşənbə,cümə axşamı,cümə,şənbə'.split(',')
const S = 'B.,B.E.,Ç.A.,Ç.,C.A.,C.,Ş.'.split(',')
const U = { year: 'il', month: 'ay', week: 'həftə', day: 'gün', hour: 'saat', minute: 'dəqiqə', second: 'saniyə' }
const pad = (/** @type {number} */ n) => String(n).padStart(2, '0')

/** @type {import('./intl').IntlNames} */
const az = {
  // n 23.10.2026, m oktyabr 2026, mo oktyabr, ws B.E., wl bazar ertəsi, s 23 okt, l 23 oktyabr 2026, f … , cümə
  date: (d, k) => {
    const m = M[d.getMonth()]
    const n = d.getDate()
    const y = d.getFullYear()
    return k === 'n' ? `${pad(n)}.${pad(d.getMonth() + 1)}.${y}` : k === 'm' ? `${m} ${y}` : k === 'mo' ? m : k === 'ws' ? S[d.getDay()] : k === 'wl' ? W[d.getDay()] : k === 's' ? `${n} ${m.slice(0, 3)}` : `${n} ${m} ${y}${k === 'f' ? ', ' + W[d.getDay()] : ''}`
  },
  today: 'bu gün',
  ago: (v, unit) => `${Math.abs(v)} ${U[unit]} ${v < 0 ? 'öncə' : 'sonra'}`,
}
;(/** @type {any} */ (globalThis).__qat_intl ||= {}).az = az
export default az
