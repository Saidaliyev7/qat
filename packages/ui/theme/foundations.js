// The qat/ui foundations that are not colours (9b B1): read from the Claude Design project
// "Qat frontend framework identity" — `UI Kit.dc.html` (etag 1792742895722150) for the scales, and
// `Code.dc.html` (etag 1792741194847005) for the code-only concept palette. The colours themselves
// are design/ui-tokens.js. scripts/tokens.mjs turns both into theme/tokens.css.

/** the type scale: [token, px, weight, letter-spacing] (UI Kit "Type"); Inter, its display cut from 32 px up */
export const TYPE = [
  ['display-40', 40, 600, '-0.025em'],
  ['display-32', 32, 600, '-0.02em'],
  ['title-24', 24, 600, '-0.015em'],
  ['title-20', 20, 500, '-0.01em'],
  ['body-17', 17, 400, '0'],
  ['label-15', 15, 500, '0'],
  ['caption-13', 13, 400, '0'],
  ['micro-12', 12, 400, '0'],
  ['code-14', 14, 400, '0'],
]

/** the families (UI Kit "Type"): code in Commit Mono, JetBrains Mono for what it lacks */
export const FONTS = {
  // ('Inter fallback': a local face with Inter's metrics, so the swap to Inter moves no line — tokens.mjs)
  sans: "Inter, 'Inter fallback', system-ui, sans-serif",
  // ('Commit Mono fallback': Courier New's metrics are Commit Mono's — the swap moves nothing)
  mono: "'Commit Mono', 'JetBrains Mono', 'Commit Mono fallback', ui-monospace, monospace",
}

/** the 8 px rhythm (UI Kit "Space scale") */
export const SPACE = [4, 8, 12, 16, 24, 32, 48, 64]

/** radius by hierarchy (UI Kit): controls, panels and inputs, overlays, pills */
export const RADIUS = { control: '4px', panel: '8px', overlay: '14px', pill: '999px' }

/** control heights and paddings (UI Kit "Rhythm" and "Space scale") */
export const CONTROL = { 'height-sm': '28px', height: '36px', 'height-lg': '44px', 'pad-sm': '8px 12px', pad: '10px 14px', 'pad-lg': '12px 18px' }

/** panel insets (UI Kit) */
export const INSET = { sm: '16px', md: '24px', lg: '32px' }

/** motion (UI Kit): 120–200 ms on one curve; overlays scale from 0.98 and fade in 160 ms */
export const MOTION = { ease: 'cubic-bezier(.2,.8,.2,1)', fast: '120ms', base: '160ms', slow: '200ms' }

/** the one shadow, per mode (UI Kit: elevation is surface steps, the floating layer alone has a shadow) */
export const SHADOW = { light: '0 12px 32px rgba(0,0,0,.14)', dark: '0 12px 32px rgba(0,0,0,.45)' }

/**
 * The code-only concept palette (Code.dc.html), per mode. Light `load` and `effect` are one step
 * darker than the page's (#B86A00, #148A5C), as UI Kit darkened the same hues for warning and
 * success: the page's values are 4.12:1 and 4.36:1 on white, under the 4.5:1 a 13.5 px token needs.
 */
export const CODE = {
  light: { 'code-bg': '#FFFFFF', kw: '#A3326A', str: '#7A5230', punct: '#4A4A46', state: '#0A66C2', derived: '#7A3EE6', load: '#8A4F00', effect: '#0F6E49', error: '#C8373F' },
  dark: { 'code-bg': '#1E1E20', kw: '#F0A2C6', str: '#D9B48F', punct: '#B5B5B0', state: '#4C9BFF', derived: '#B49CFF', load: '#FFB84D', effect: '#5CE6A8', error: '#FF7A7A' },
}

/** what a face carries (code points; ranges inclusive): Latin text with its usual punctuation (ı too: the fonts keep it with Latin; no soft hyphen, which no face here maps) */
export const LATIN = [[0x20, 0x7e], [0xa0, 0xac], [0xae, 0xff], [0x131, 0x131], [0x2013, 0x2014], [0x2018, 0x201a], [0x201c, 0x201e], [0x2022, 0x2022], [0x2026, 0x2026], [0x2039, 0x203a], [0x2044, 0x2044], [0x20ac, 0x20ac], [0x2122, 0x2122], [0x2212, 0x2212]]
/** the signs code shows — Δ ‰ arrows ≈ ≠ ≡ ≤ ≥: Commit Mono draws them; the fonts' Inter has none (text falls back for these) */
export const SIGNS = [[0x394, 0x394], [0x2030, 0x2030], [0x2190, 0x2195], [0x2248, 0x2248], [0x2260, 0x2261], [0x2264, 0x2265]]
/** what Azerbaijani adds to Latin-1 and ı (ç ö ü are in it): ğ İ ş ə and their capitals, and the manat sign */
export const AZ = [[0x11e, 0x11f], [0x130, 0x130], [0x15e, 0x15f], [0x18f, 0x18f], [0x259, 0x259], [0x20bc, 0x20bc]]
/** of those, what Commit Mono draws (Ğ ğ İ Ş ş); JetBrains Mono draws Ə ə, and ₼ is Inter's (a Commit Mono face of Inter's file) */
export const AZ_COMMIT = [[0x11e, 0x11f], [0x130, 0x130], [0x15e, 0x15f]]
export const AZ_JETBRAINS = [[0x18f, 0x18f], [0x259, 0x259]]

/**
 * The self-hosted faces (fontsource, OFL-1.1), each subset to what it is for (scripts/tokens.mjs,
 * harfbuzz): one Latin file per face, Azerbaijani's letters apart — a page downloads them only when
 * it shows one (unicode-range). Inter keeps both axes (weight cut to the scale's 400–600, and optical
 * size: the display cut from 32 px up). Commit Mono draws the signs and Ğ ğ İ Ş ş; JetBrains Mono,
 * next in the stack, Ə ə. A face claims only what its file draws: tokens.mjs checks each one's cmap.
 */
export const FACES = [
  { out: 'inter-latin.woff2', family: 'Inter', pkg: '@fontsource-variable/inter', file: 'inter-latin-opsz-normal.woff2', weight: '400 600', variable: true, axes: { wght: { min: 400, max: 600 } }, chars: LATIN },
  { out: 'inter-az.woff2', family: 'Inter', pkg: '@fontsource-variable/inter', file: 'inter-latin-ext-opsz-normal.woff2', weight: '400 600', variable: true, axes: { wght: { min: 400, max: 600 } }, chars: AZ },
  { out: 'commit-mono-400.woff2', family: 'Commit Mono', pkg: '@fontsource/commit-mono', file: 'commit-mono-latin-400-normal.woff2', weight: '400', chars: [...LATIN, ...SIGNS, ...AZ_COMMIT] },
  { out: 'commit-mono-500.woff2', family: 'Commit Mono', pkg: '@fontsource/commit-mono', file: 'commit-mono-latin-500-normal.woff2', weight: '500', chars: [...LATIN, ...SIGNS, ...AZ_COMMIT] },
  // (₼ in code: Inter's, from the file Inter's own face loads — the same URL, fetched once; one face per
  // Commit Mono weight, as faces of one family are told apart by their descriptors)
  { out: 'inter-az.woff2', same: true, family: 'Commit Mono', weight: '400', variable: true, chars: [[0x20bc, 0x20bc]] },
  { out: 'inter-az.woff2', same: true, family: 'Commit Mono', weight: '500', variable: true, chars: [[0x20bc, 0x20bc]] },
  { out: 'jetbrains-mono-az.woff2', family: 'JetBrains Mono', pkg: '@fontsource-variable/jetbrains-mono', file: 'jetbrains-mono-latin-ext-wght-normal.woff2', weight: '100 800', variable: true, chars: AZ_JETBRAINS },
]
