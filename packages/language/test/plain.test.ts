// A link to no route, said plainly (D338): TypeScript's message is the route table three times.
import { describe, expect, it } from 'vitest'
import { plain } from '../src/plain'

const tail = '(routes.d.ts lists them; an external link starts with its scheme: https://…; a link to what is no route — a folder of public/, another app here — takes `data-no-router`)'
describe('plain(): a TypeScript message as qatjs check gives it', () => {
  it('a link to no route: the path, the nearest route, how an external link is written', () => {
    const type = '"/" | `/users/${string}` | `/teams/${string}/members/${string}` | `/?${string}` | `/users/${string}?${string}` | `/#${string}` | `${string}:${string}` | `#${string}` | `?${string}` | `//${string}` | null | undefined'
    expect(plain(2322, `Type '"/userz/7"' is not assignable to type '${type}'.`)).toBe(`"/userz/7" is not a route of this app. The nearest is /users/:param. ${tail}`)
    expect(plain(2322, `Type '"/teams/1/member/2?x=1"' is not assignable to type '${type}'.`)).toBe(`"/teams/1/member/2?x=1" is not a route of this app. The nearest is /teams/:param/members/:param2. ${tail}`)
    // (nothing near: no guess)
    expect(plain(2322, `Type '"/something/else/entirely"' is not assignable to type '${type}'.`)).toBe(`"/something/else/entirely" is not a route of this app. ${tail}`)
  })
  it('a long table, cut short by TypeScript, with its own near match (TS2820)', () => {
    const message = `Type '"/cataloge"' is not assignable to type '"/" | "/catalog" | \`/product/\${string}\` | \`/?\${string}\` | \`/catalog?\${string}\` | ... 20 more ... | undefined'. Did you mean '"/catalog"'?`
    expect(plain(2820, message)).toBe(`"/cataloge" is not a route of this app. The nearest is /catalog. ${tail}`)
  })
  it('any other message is TypeScript’s, as it is', () => {
    for (const m of [`Type '"x"' is not assignable to type '"a" | "b"'.`, `Type 'number' is not assignable to type 'string'.`, `Property 'id' is missing in type '{}'`]) expect(plain(2322, m)).toBe(m)
    expect(plain(2345, `Type '"/x"' is not assignable to type '\`/?\${string}\`'.`)).toContain('not assignable')
  })
})

describe('usesClass(): the class under the pointer, found in a selector', () => {
  it('any text is a class name: brackets, colons and percent signs are not a pattern', async () => {
    const { usesClass } = await import('../src/service')
    expect(usesClass('.card .title', 'title')).toBe(true)
    expect(usesClass('.title-large', 'title')).toBe(false)
    expect(usesClass('.btn-primary:hover', 'btn-primary')).toBe(true)
    // (what threw: an unbalanced bracket, a group)
    for (const word of ['w-[calc(100%-4px)]', 'sm:p-2', 'a(b', 'x[', 'p-1.5']) expect(() => usesClass('.other', word)).not.toThrow()
    expect(usesClass('.a\\(b', 'a(b')).toBe(false)
  })
})
