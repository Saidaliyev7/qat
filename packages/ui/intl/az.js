// @qat/ui/intl-az: Azerbaijani for qat/ui — its own words (`words`, 9c B1), and its dates where the
// browser's Intl has none. Chromium ships a reduced ICU: it resolves `az` but answers with the root
// locale ("2026 M10", "Fri", "2026-10-23"). The dates ask this registry for what Intl lacks; say()
// asks it for each word. The toolchain imports this module only when the app is configured for az
// (locales/az.json, or <html lang="az">) and one of its modules reads the registry (D241); an app
// can also import it itself.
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
  // qat/ui's own words (9c B1; the keys and their English: intl/en.js)
  words: {
    actions: "Əməliyyatlar",
    allDay: "Bütün gün",
    allDayOn: "{date}, bütün gün",
    anyDate: "İstənilən tarix",
    atMost: "Ən çox {n}",
    breadcrumb: "Naviqasiya yolu",
    cancel: "Ləğv et",
    chooseColour: "Rəng seçin",
    chooseDate: "Tarix seçin",
    chooseFile: "birini seçin",
    chooseFiles: "faylları seçin",
    chooseTime: "Vaxt seçin",
    clear: "Təmizlə",
    close: "Bağla",
    collapseNav: "Naviqasiyanı yığ",
    colourFormat: "Rəngi #RRGGBB kimi daxil edin",
    create: "\"{text}\" yarat",
    dateFormat: "Tarixi {hint} kimi daxil edin",
    decrease: "Azalt",
    digit: "Rəqəm {n} / {count}",
    dismiss: "Gizlət",
    dropFile: "Faylı bura atın və ya",
    dropFiles: "Faylları bura atın və ya",
    dropped: "buraxıldı, mövqe",
    esc: "Esc",
    expandNav: "Naviqasiyanı aç",
    hiddenLevels: "Gizli səviyyələri göstər",
    hours: "Saatlar",
    increase: "Artır",
    inspector: "İnspektor",
    island: "ada {name}",
    last7: "Son 7 gün",
    loadFailed: "Bunu yükləmək olmadı",
    loading: "Yüklənir",
    main: "Əsas",
    minutes: "Dəqiqələr",
    month: "Ay",
    moreTabs: "Digər tablar",
    moved: "köçürüldü, mövqe",
    newEvent: "Yeni hadisə",
    newEventOn: "{date} üçün yeni hadisə",
    newTab: "(yeni tabda açılır)",
    nextMonth: "Növbəti ay",
    nextPage: "Növbəti səhifə",
    noCommand: "Uyğun əmr yoxdur",
    noMatch: "Uyğunluq yoxdur",
    nothingYet: "Hələ heç nə yoxdur",
    notifications: "Bildirişlər",
    outOf: "{n} / {count}",
    page: "Səhifə {n}",
    pagination: "Səhifələr",
    palette: "Əmrlər paleti",
    partFailed: "Səhifənin bu hissəsi işləmədi",
    pickRange: "Əvvəlcə ilk günü, sonra son günü seçin",
    pickedUp: "götürüldü, mövqe",
    position: "{name}, {what} {n} / {count}",
    presets: "Hazır seçimlər",
    prevMonth: "Əvvəlki ay",
    prevPage: "Əvvəlki səhifə",
    putBack: "yerinə qoyuldu, mövqe",
    rangeDays: "{range}, {n} gün",
    refreshing: "Yenilənir",
    removeItem: "Sil: {name}",
    restWorks: "Qalan hissə işləyir.",
    retry: "Yenidən cəhd et",
    retryFile: "Yenidən cəhd et: {name}",
    searchCommands: "Əmrləri axtar",
    selectAll: "Bütün sətirləri seç",
    selected: "{n} seçilib",
    showLess: "Daha az göstər",
    showMore: "Daha çox göstər",
    showPassword: "Parolu göstər",
    thisMonth: "Bu ay",
    timeFormat: "Vaxtı ss:dd kimi daxil edin",
    today: "Bu gün",
    tooLarge: "Çox böyükdür. Hədd: {limit}.",
    tryAgain: "Yenidən cəhd et",
    uploading: "Yüklənir: {name}",
    wrongKind: "Bu növ qəbul edilmir ({accept})",
    year: "İl",
  },
}
;(/** @type {any} */ (globalThis).__qat_intl ||= {}).az = az
export default az
