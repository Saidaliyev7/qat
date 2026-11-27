// JSON as tsconfig.json and jsconfig.json are written: with comments and trailing commas. Read by
// its characters, a string as a string: a `//` in a URL and a `/**/` in a glob ("src/**/*") are
// text, not comments (D351 — a pattern over the whole file took them out of the strings).

/**
 * The text as plain JSON: comments blanked, trailing commas dropped, strings as they are
 * @param {string} text
 */
export function stripJSONC(text) {
  let out = ''
  for (let i = 0; i < text.length; ) {
    const c = text[i]
    if (c === '"') {
      let j = i + 1
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1
      out += text.slice(i, j + 1)
      i = j + 1
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++
    } else if (c === '/' && text[i + 1] === '*') {
      const e = text.indexOf('*/', i + 2)
      i = e < 0 ? text.length : e + 2
    } else {
      out += c
      i++
    }
  }
  // (a comma before a closing bracket: outside strings only)
  let res = ''
  for (let i = 0; i < out.length; ) {
    const c = out[i]
    if (c === '"') {
      let j = i + 1
      while (j < out.length && out[j] !== '"') j += out[j] === '\\' ? 2 : 1
      res += out.slice(i, j + 1)
      i = j + 1
    } else if (c === ',' && /^\s*[}\]]/.test(out.slice(i + 1))) i++
    else {
      res += c
      i++
    }
  }
  return res
}

/**
 * Parse JSON with comments and trailing commas (throws as JSON.parse does)
 * @param {string} text
 * @returns {any}
 */
export const parseJSONC = (text) => JSON.parse(stripJSONC(text))
