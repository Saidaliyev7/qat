// `qatjs dev`'s transform cache and a file saved empty or half-written (an editor's atomic save,
// a file being made): the result was kept by the file's mtime alone, so the empty module read
// at that instant stayed for the finished file when both writes fell in one tick of the clock —
// the page then failed with "L.c is not a function" until the cache was cleared (D375).
import { mkdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createTransformer, diskCache } from '../src/transform.js'

const root = join(process.cwd(), 'packages/toolchain/test/.out/dev-cache')
const env = { names: { public: [], private: [] }, client: {}, runtime: [] }
const PAGE = 'export default function Home() {\n  return <h1>Home</h1>\n}\n'
/** write `text` and give the file the time `at` (a clock with one tick for both writes) */
const save = (file: string, text: string, at: Date) => (writeFileSync(file, text), utimesSync(file, at, at))

describe('the dev transform cache', () => {
  it('a file read empty is read again when it has its text, also at the same mtime', async () => {
    rmSync(root, { recursive: true, force: true })
    mkdirSync(join(root, 'src'), { recursive: true })
    const file = join(root, 'src/home.qx')
    const at = new Date('2026-12-05T10:00:00Z')
    const tx = createTransformer({ root, env, disk: diskCache(root) })
    save(file, '', at)
    const empty = await tx.transform(file)
    expect(empty.code).not.toContain('Home')
    save(file, PAGE, at)
    expect(statSync(file).mtimeMs).toBe(at.getTime())
    expect((await tx.transform(file)).code).toContain('Home')
    // (and an empty component is never the cache's: asked again, it is read again)
    expect(tx.cache.has(file)).toBe(true)
    save(file, '', at)
    await tx.transform(file)
    expect(tx.cache.has(file)).toBe(false)
  })
  it('a file that changes while it is compiled is not kept', async () => {
    rmSync(root, { recursive: true, force: true })
    mkdirSync(join(root, 'src'), { recursive: true })
    const file = join(root, 'src/page.qx')
    const tx = createTransformer({ root, env })
    writeFileSync(file, PAGE)
    const first = tx.transform(file)
    writeFileSync(file, PAGE.replaceAll('Home', 'Later') + '// more\n') // (saved again before the compile ends)
    await first
    expect((await tx.transform(file)).code).toContain('Later')
  })
})
