// A React remote whose component is a named export (D375): the expose's wrapper imported the
// file's default, so `export function Rating` failed the build with MISSING_EXPORT "default" —
// though a Vue or an Angular expose could name its export. A React expose takes `export` too, and
// with none the file's default, else its one exported component.
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { compressReact } from '../src/federation.js'

// (under the React example: its node_modules has react, react-dom and @qatjs/bridge-react)
const base = join(process.cwd(), 'examples/federation/widgets/.out')
const remote = (name: string, files: Record<string, string>) => {
  const root = join(base, name)
  rmSync(root, { recursive: true, force: true })
  mkdirSync(join(root, 'src'), { recursive: true })
  for (const [f, text] of Object.entries(files)) writeFileSync(join(root, f), text)
  return root
}
const built = (root: string) => readdirSync(join(root, 'dist/assets')).filter((f) => f.endsWith('.js')).map((f) => readFileSync(join(root, 'dist/assets', f), 'utf8')).join('\n')
const NAMED = "export function Rating({ value }) {\n  return <b className=\"named-rating\">{value}</b>\n}\nexport const MAX = 5\n"

describe('a React remote’s expose', () => {
  it('a file with one exported component and no default is that component', async () => {
    const root = remote('react-named', { 'src/Rating.jsx': NAMED })
    await compressReact(root, { name: 'named', framework: 'react', exposes: { './Rating': './src/Rating.jsx' } }, { outDir: join(root, 'dist'), log: null, t0: 0 })
    expect(built(root)).toContain('named-rating')
  }, 60_000)
  it('`export` names one of several', async () => {
    const root = remote('react-export', { 'src/widgets.jsx': "export function Stars() {\n  return <i className=\"the-stars\" />\n}\nexport function Badge() {\n  return <i className=\"the-badge\" />\n}\n" })
    await compressReact(root, { name: 'picked', framework: 'react', exposes: { './Badge': { file: './src/widgets.jsx', export: 'Badge' } } }, { outDir: join(root, 'dist'), log: null, t0: 0 })
    const code = built(root)
    expect(code).toContain('the-badge')
    expect(code).not.toContain('the-stars')
  }, 60_000)
  it('a name the file does not export stops the build, and says which it has', async () => {
    const root = remote('react-missing', { 'src/Rating.jsx': NAMED })
    const err = await compressReact(root, { name: 'missing', framework: 'react', exposes: { './Rating': { file: './src/Rating.jsx', export: 'Stars' } } }, { outDir: join(root, 'dist'), log: null, t0: 0 }).then(() => null, (e) => String(e.message))
    expect(err).toMatch(/Rating\.jsx exports no "Stars"/)
  }, 60_000)
})
