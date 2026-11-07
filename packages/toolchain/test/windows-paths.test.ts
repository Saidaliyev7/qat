// Windows paths without a Windows machine (D116: no remote yet). The helpers that turn file paths
// into URL paths, import specifiers and import-map keys take the `node:path` flavour as an
// argument; here they get `path.win32`, so the Windows behaviour is checked on POSIX. The same
// helpers with the platform's `path` (POSIX here) must leave every path as it was.
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { fileOfURL, inside, relativeUnder, relativeURL, servedPath, specifier, toURLPath, urlPathOf } from '../src/paths.js'
import { ownFile } from '../src/bundle/graph.js'
import { matchesGlob } from '../src/glob.js'
import { subpathSpec } from '../src/modules.js'
import { socketPath } from '../src/mcp.js'
import { inside as tsInside, relativePosix, toPosix } from '../../language/src/paths'

const { win32, posix } = path

describe('toURLPath: `\\` → `/` on Windows only', () => {
  it('Windows paths get `/`', () => {
    expect(toURLPath('src\\pages\\home.qx', win32)).toBe('src/pages/home.qx')
    expect(toURLPath('\\src\\main.js', win32)).toBe('/src/main.js')
    expect(toURLPath('C:\\app\\src\\a.qx', win32)).toBe('C:/app/src/a.qx')
    expect(toURLPath('already/forward', win32)).toBe('already/forward')
  })
  it('POSIX paths are unchanged (a `\\` is part of a file name there)', () => {
    expect(toURLPath('src/pages/home.qx', posix)).toBe('src/pages/home.qx')
    expect(toURLPath('odd\\name.qx', posix)).toBe('odd\\name.qx')
  })
})

describe('relative paths as URLs and import specifiers (manifest keys, qatjs migrate, qatjs check keys)', () => {
  it('relativeURL', () => {
    expect(relativeURL('C:\\app', 'C:\\app\\src\\pages\\home.qx', win32)).toBe('src/pages/home.qx')
    expect(relativeURL('C:\\app\\src\\pages', 'C:\\app\\src\\lib\\api.js', win32)).toBe('../lib/api.js')
    // (mixed separators, as TypeScript and Vite plugins report them on Windows)
    expect(relativeURL('C:\\app', 'C:/app/src/a.qx', win32)).toBe('src/a.qx')
    expect(relativeURL('/app', '/app/src/a.qx', posix)).toBe('src/a.qx')
  })
  it('specifier: ./ or ../, never a backslash', () => {
    expect(specifier('C:\\app\\src\\pages', 'C:\\app\\src\\components\\Nav.qx', win32)).toBe('../components/Nav.qx')
    expect(specifier('C:\\app\\src', 'C:\\app\\src\\Nav.qx', win32)).toBe('./Nav.qx')
    expect(specifier('C:\\app', 'C:\\app\\routes.js', win32)).toBe('./routes.js')
    expect(specifier('/app/src', '/app/src/Nav.qx', posix)).toBe('./Nav.qx')
    expect(specifier('/app/src/pages', '/app/lib/x.js', posix)).toBe('../../lib/x.js')
    // a dotfile is still a relative specifier
    expect(specifier('/app', '/app/.storybook/x.js', posix)).toBe('./.storybook/x.js')
  })
  it('urlPathOf: a file under the root as the URL the dev server serves it at', () => {
    expect(urlPathOf('C:\\app', 'C:\\app\\src\\main.qx', win32)).toBe('/src/main.qx')
    expect(urlPathOf('/app', '/app/src/main.qx', posix)).toBe('/src/main.qx')
  })
})

describe('inside: the dev server and qatjs preview stay in the project', () => {
  it('Windows: drive letters, mixed separators, siblings', () => {
    expect(inside('C:\\app', 'C:\\app\\src\\a.qx', win32)).toBe(true)
    expect(inside('C:\\app', 'C:\\app', win32)).toBe(true)
    expect(inside('C:\\app', 'C:/app/tsconfig.json', win32)).toBe(true)
    expect(inside('C:\\app', 'C:\\app2\\secret.txt', win32)).toBe(false)
    expect(inside('C:\\app', 'D:\\app\\a.qx', win32)).toBe(false)
    expect(inside('C:\\app', 'C:\\secret.txt', win32)).toBe(false)
  })
  it('POSIX: a sibling sharing the prefix is outside (`startsWith(root)` let /app2 through)', () => {
    expect(inside('/app', '/app/src/a.qx', posix)).toBe(true)
    expect(inside('/app', '/app2/secret.txt', posix)).toBe(false)
    expect(inside('/app', '/app/..data', posix)).toBe(true)
  })
  it('the language package’s copy agrees', () => {
    expect(tsInside('C:\\app', 'C:/app', win32)).toBe(true)
    expect(tsInside('C:\\app', 'C:\\app2', win32)).toBe(false)
    expect(tsInside('/app', '/app2', posix)).toBe(false)
  })
})

describe('fileOfURL: URL path → file (the dev server, qatjs preview)', () => {
  it('Windows: `/` in the URL becomes `\\`', () => {
    expect(fileOfURL('C:\\app', '/src/main.qx', win32)).toBe('C:\\app\\src\\main.qx')
    expect(fileOfURL('C:\\app', '/', win32)).toBe('C:\\app\\')
    expect(fileOfURL('C:\\app\\public', '/favicon.ico', win32)).toBe('C:\\app\\public\\favicon.ico')
  })
  it('Windows: `%5C..` decodes to a separator there — it cannot leave the project', () => {
    expect(fileOfURL('C:\\app', '/..\\..\\Windows\\win.ini', win32)).toBe(null)
    expect(fileOfURL('C:\\app', '/src\\..\\..\\app2\\x', win32)).toBe(null)
    expect(fileOfURL('C:\\app', '/src\\..\\index.html', win32)).toBe('C:\\app\\index.html')
  })
  it('POSIX: the same results as before, except a path into a sibling directory', () => {
    expect(fileOfURL('/app', '/src/main.qx', posix)).toBe('/app/src/main.qx')
    expect(fileOfURL('/app', '/../app2/x', posix)).toBe(null)
    // (a backslash is a name character on POSIX: it stays in the project)
    expect(fileOfURL('/app', '/a\\..\\..\\x', posix)).toBe('/app/a\\..\\..\\x')
  })
})

describe('servedPath: a plugin-resolved id → its dev URL (resolveSpecs)', () => {
  it('Windows ids with either separator', () => {
    expect(servedPath('C:\\app', 'C:\\app\\src\\icon.svg', win32)).toBe('/src/icon.svg')
    expect(servedPath('C:\\app', 'C:/app/src/icon.svg', win32)).toBe('/src/icon.svg')
    expect(servedPath('C:\\app', 'C:\\app2\\icon.svg', win32)).toBe(null)
    expect(servedPath('C:\\app', '\0virtual:icons', win32)).toBe(null)
  })
  it('Windows: the drive letter in either case (Node, TypeScript and Rolldown disagree on it)', () => {
    expect(servedPath('C:\\app', 'c:\\app\\src\\icon.svg', win32)).toBe('/src/icon.svg')
    expect(servedPath('c:\\app', 'C:/app/src/icon.svg', win32)).toBe('/src/icon.svg')
    expect(servedPath('C:\\app', 'C:\\App\\src\\icon.svg', win32)).toBe('/src/icon.svg')
    expect(servedPath('C:\\app', 'C:\\app', win32)).toBe(null)
    expect(servedPath('C:\\app', 'src\\icon.svg', win32)).toBe(null) // (not a resolved id)
  })
  it('POSIX: as before (`id.startsWith(root + "/")`)', () => {
    expect(servedPath('/app', '/app/src/icon.svg', posix)).toBe('/src/icon.svg')
    expect(servedPath('/app', '/app2/icon.svg', posix)).toBe(null)
  })
})

describe('import-map keys (qatjs dev, CommonJS packages)', () => {
  it('`name` + subpath with `/` on every platform (path.join gave `react\\jsx-runtime` on Windows)', () => {
    expect(win32.join('react', './jsx-runtime')).toBe('react\\jsx-runtime') // (the bug)
    expect(subpathSpec('react', './jsx-runtime')).toBe('react/jsx-runtime')
    expect(subpathSpec('react', '.')).toBe('react')
    expect(subpathSpec('@scope/pkg', './a/b')).toBe('@scope/pkg/a/b')
  })
})

describe('the MCP socket (`qatjs migrate --ai` → `qatjs mcp`)', () => {
  it('Windows: a named pipe, one per project', () => {
    const a = socketPath('C:\\app', { platform: 'win32' })
    expect(a).toMatch(/^\\\\\.\\pipe\\qat-mcp-[0-9a-f]{16}$/)
    expect(socketPath('C:\\app', { platform: 'win32' })).toBe(a)
    expect(socketPath('C:\\other\\app', { platform: 'win32' })).not.toBe(a)
  })
  it('POSIX: in node_modules/.qat when the path fits a socket address, else in the temp directory', () => {
    expect(socketPath('/home/me/app', { platform: 'linux' })).toBe('/home/me/app/node_modules/.qat/mcp.sock')
    const deep = '/home/me/' + 'very-long-directory-name/'.repeat(5) + 'app'
    const p = socketPath(deep, { platform: 'darwin', tmp: '/tmp' })
    expect(p).toMatch(/^\/tmp\/qat-mcp-[0-9a-f]{16}\.sock$/)
    expect(Buffer.byteLength(p)).toBeLessThanOrEqual(104)
  })
})

describe('diagnostics name files with `/` (@qatjs/language)', () => {
  it('relativePosix and toPosix', () => {
    expect(relativePosix('C:\\app', 'C:/app/src/a.qx', win32)).toBe('src/a.qx')
    expect(relativePosix('C:\\app', 'C:\\app\\src\\a.qx', win32)).toBe('src/a.qx')
    expect(relativePosix('/app', '/app/src/a.qx', posix)).toBe('src/a.qx')
    expect(toPosix('C:\\app\\__qat_check__.tsconfig.json', win32)).toBe('C:/app/__qat_check__.tsconfig.json')
    expect(toPosix('/app/x\\y', posix)).toBe('/app/x\\y')
  })
})

describe('relativeUnder and ownFile: is a module the app’s own (compress: chunking, report.json labels)', () => {
  it('Windows: either separator, either drive-letter case, never a sibling', () => {
    expect(relativeUnder('C:\\app', 'C:\\app\\src\\a.qx', win32)).toBe('src/a.qx')
    expect(relativeUnder('C:\\app', 'c:/app/src/a.qx', win32)).toBe('src/a.qx')
    expect(relativeUnder('C:\\app', 'C:\\app2\\a.qx', win32)).toBe(null)
    expect(relativeUnder('C:\\app', 'D:\\app\\a.qx', win32)).toBe(null)
    expect(relativeUnder('C:\\app', '\0virtual:x', win32)).toBe(null)
  })
  it('ownFile: under root and not in a node_modules there (`file.startsWith(root + "/")` missed `c:` against `C:`)', () => {
    expect(ownFile('C:\\app', 'c:/app/src/pages/home.qx', win32)).toBe('src/pages/home.qx')
    expect(ownFile('C:\\app', 'C:\\app\\node_modules\\qat\\dist\\index.js', win32)).toBe(null)
    expect(ownFile('C:\\app', 'C:\\app\\packages\\ui\\node_modules\\x\\a.js', win32)).toBe(null)
    expect(ownFile('C:\\app', 'C:\\other\\a.js', win32)).toBe(null)
  })
  it('POSIX: unchanged', () => {
    expect(ownFile('/app', '/app/src/a.qx', posix)).toBe('src/a.qx')
    expect(ownFile('/app', '/app/node_modules/qat/x.js', posix)).toBe(null)
    expect(ownFile('/app', '/app2/a.qx', posix)).toBe(null)
    expect(relativeUnder('/app', '/app', posix)).toBe(null)
  })
})

describe('matchesGlob: a file added or removed re-runs the import.meta.glob calls it matches (qatjs dev)', () => {
  const globs = [{ patterns: ['./pages/*.qx', '!./pages/_*.qx'] }, { patterns: '/content/**/*.md' }]
  it('Windows paths (the watcher names files with a backslash)', () => {
    expect(matchesGlob(globs, 'C:\\app\\src\\main.js', 'C:\\app', 'C:\\app\\src\\pages\\home.qx', win32)).toBe(true)
    expect(matchesGlob(globs, 'C:\\app\\src\\main.js', 'C:\\app', 'C:\\app\\src\\pages\\_draft.qx', win32)).toBe(false)
    expect(matchesGlob(globs, 'C:\\app\\src\\main.js', 'C:\\app', 'C:\\app\\content\\blog\\a.md', win32)).toBe(true)
    expect(matchesGlob(globs, 'C:\\app\\src\\main.js', 'C:\\app', 'C:\\app\\src\\lib\\x.qx', win32)).toBe(false)
  })
  it('POSIX paths', () => {
    expect(matchesGlob(globs, '/app/src/main.js', '/app', '/app/src/pages/home.qx', posix)).toBe(true)
    expect(matchesGlob(globs, '/app/src/main.js', '/app', '/app/content/blog/a.md', posix)).toBe(true)
    expect(matchesGlob(globs, '/app/src/main.js', '/app', '/app/src/pages/_draft.qx', posix)).toBe(false)
  })
})
