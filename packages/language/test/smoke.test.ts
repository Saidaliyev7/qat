import { describe, expect, it } from 'vitest'
import { checkAll } from '../src'

const dir = process.cwd() + '/packages/language/test/fixtures/smoke'

describe('typecheck smoke', () => {
  it('reports TS errors at .qx locations', async () => {
    const d = await checkAll(dir)
    console.log(d.map((x) => `${x.file}:${x.line}:${x.col} ${x.code} ${x.message.split('\n')[0]}`).join('\n'))
    expect(d.length).toBeGreaterThan(0)
  })
})
