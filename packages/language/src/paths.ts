// File paths in diagnostics and in the compiler's file sets use `/` on every platform: TypeScript
// reports `C:/app/src/a.qx` on Windows while Node's `relative` gives `src\a.qx`, and the compiler's
// cross-file check resolves `./a.qx` between `/`-separated keys. The `node:path` flavour is the last
// argument (the platform's by default), so the Windows behaviour is tested anywhere with `path.win32`.
import * as nodePath from 'node:path'

type Path = typeof nodePath

/** a file path with `/` separators; on POSIX unchanged (a `\` there is part of a name) */
export const toPosix = (p: string, path: Path = nodePath): string => (path.sep === '\\' ? p.replaceAll('\\', '/') : p)

/** `to` relative to `from`, with `/` separators */
export const relativePosix = (from: string, to: string, path: Path = nodePath): string => toPosix(path.relative(from, to), path)

/** is `file` `dir` itself or inside it? (either separator; not a sibling sharing its prefix) */
export function inside(dir: string, file: string, path: Path = nodePath): boolean {
  const rel = path.relative(dir, file)
  return rel === '' || (!/^\.\.([\\/]|$)/.test(rel) && !path.isAbsolute(rel))
}
