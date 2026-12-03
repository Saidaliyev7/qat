// React's names for attributes that HTML and SVG spell another way (D345). A template is markup:
// `strokeWidth="2"` is an attribute no SVG element reads, `ariaLabel` one no reader announces,
// `defaultValue` one no input takes — each compiled without a word and did nothing. The compiler
// says the real name (QX-REACT-ATTR, as for `className`), and `qatjs migrate` writes it.

/** SVG's presentation attributes, which are written with dashes (the camelCase ones — viewBox, gradientUnits, … — are not here) */
const SVG_DASHED = new Set(
  'accentHeight alignmentBaseline arabicForm baselineShift capHeight clipPath clipRule colorInterpolation colorInterpolationFilters colorProfile colorRendering dominantBaseline enableBackground fillOpacity fillRule floodColor floodOpacity fontFamily fontSize fontSizeAdjust fontStretch fontStyle fontVariant fontWeight glyphName glyphOrientationHorizontal glyphOrientationVertical horizAdvX horizOriginX imageRendering letterSpacing lightingColor markerEnd markerMid markerStart overlinePosition overlineThickness paintOrder pointerEvents shapeRendering stopColor stopOpacity strikethroughPosition strikethroughThickness strokeDasharray strokeDashoffset strokeLinecap strokeLinejoin strokeMiterlimit strokeOpacity strokeWidth textAnchor textDecoration textRendering transformOrigin underlinePosition underlineThickness unicodeBidi unicodeRange unitsPerEm vectorEffect vertAdvY vertOriginX vertOriginY wordSpacing writingMode xHeight'.split(' '),
)
const OTHER: Record<string, string> = {
  className: 'class',
  htmlFor: 'for',
  xlinkHref: 'xlink:href',
  xlinkTitle: 'xlink:title',
  xlinkShow: 'xlink:show',
  xlinkActuate: 'xlink:actuate',
  xmlnsXlink: 'xmlns:xlink',
  xmlLang: 'xml:lang',
  xmlSpace: 'xml:space',
  acceptCharset: 'accept-charset',
  httpEquiv: 'http-equiv',
  // (an attribute is the value a control starts with: what React calls its default)
  defaultValue: 'value',
  defaultChecked: 'checked',
}
const dashed = (name: string) => name.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())

/**
 * The attribute an element takes for React's `name`, or null when the name is already one (or is
 * not React's). `ariaLabel` is `aria-label`, `strokeWidth` `stroke-width`, `xlinkHref` `xlink:href`.
 * @example reactAttr('strokeWidth') // 'stroke-width'
 */
export function reactAttr(name: string): string | null {
  // (own names: `constructor` was Object's, D367)
  if (Object.hasOwn(OTHER, name)) return OTHER[name]
  if (SVG_DASHED.has(name)) return dashed(name)
  // (ariaLabel, ariaLabelledBy: one dash, the rest lowercase)
  if (/^aria[A-Z]/.test(name)) return 'aria-' + name.slice(4).toLowerCase()
  return null
}
