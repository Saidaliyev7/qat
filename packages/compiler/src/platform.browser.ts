// platform.ts for the browser (the playground): POSIX paths in memory, no file reads (pass
// `readFile` in the options), and no TypeScript stripper (its safety net reports instead).
export const dirname = (p: string) => p.replace(/\/[^/]*$/, '') || '/'
export function resolve(...parts: string[]): string {
  const out: string[] = []
  for (const part of parts.join('/').split('/')) {
    if (!part || part === '.') continue
    if (part === '..') out.pop()
    else out.push(part)
  }
  return '/' + out.join('/')
}
export const readFile = (path: string): string => {
  throw new Error(`no file system in the browser: pass options.readFile to read ${path}`)
}
export const stripTypes = (): string => {
  throw new Error('TypeScript syntax the compiler does not erase itself (no stripper in the browser)')
}
/** the shadows' environment declarations: the playground serves them under this name */
export const QX_ENV = '@qatjs/compiler/qx-env.d.ts'
