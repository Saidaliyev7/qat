// A server-rendered page links every stylesheet its route's modules need (9b B5): its own chunk's
// and those of the chunks it imports statically. A component the bundler puts in a shared chunk
// keeps its CSS there; linked only from the route's own chunk, the page painted unstyled and
// shifted (Lighthouse CLS 0.27 on the docs' /ui/checkbox).
import { describe, expect, it } from 'vitest'
import { moduleMap } from '../src/server-build.js'

describe('moduleMap: a route module’s stylesheets', () => {
  it('its own and its static imports’, once each, in order', () => {
    const chunks = [
      { fileName: 'page-a.js', facadeModuleId: '/app/src/pages/a.qx', imports: ['shared.js', 'core.js'] },
      { fileName: 'page-b.js', facadeModuleId: '/app/src/pages/b.qx', imports: ['shared.js'] },
      { fileName: 'shared.js', imports: ['core.js'] },
      { fileName: 'core.js', imports: [] },
    ]
    const sheets: Record<string, { name: string; entry?: boolean }> = { 'page-a.js': { name: 'assets/a.css' }, 'shared.js': { name: 'assets/checkbox.css' }, 'core.js': { name: 'assets/site.css', entry: true } }
    const map = moduleMap({ file: '/app/src/routes.js', loaders: ['./pages/a.qx', './pages/b.qx'] }, chunks, (c: any) => sheets[c.fileName])
    expect(map[0].css).toEqual(['/assets/a.css', '/assets/checkbox.css'])
    expect(map[1].css).toEqual(['/assets/checkbox.css'])
    expect(map[1].imports).toEqual(['/assets/shared.js', '/assets/core.js'])
  })
})
