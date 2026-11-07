// Builds the panel's two hosts from src/ (the same code):
//   dist/page/       the drawer `qatjs dev --devtools` serves at /@qatjs/devtools/ (drawer.js; the panel
//                    is a chunk loaded when the drawer opens)
//   dist/extension/  the browser extension, unpacked (load it with chrome://extensions → Load
//                    unpacked), and dist/qat-devtools-extension.zip — packaged here, never published
import { build } from 'esbuild'
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { crc32, deflateRawSync } from 'node:zlib'

const dir = import.meta.dirname
const dist = join(dir, 'dist')
rmSync(dist, { recursive: true, force: true })
const common = /** @type {const} */ ({ bundle: true, format: 'esm', target: 'es2022', platform: 'browser', logLevel: 'warning', legalComments: 'none' })
await build({ ...common, entryPoints: [join(dir, 'src/drawer.js')], outdir: join(dist, 'page'), splitting: true, entryNames: '[name]', chunkNames: 'panel-[hash]' })
const ext = join(dist, 'extension')
cpSync(join(dir, 'extension'), ext, { recursive: true })
await build({ ...common, entryPoints: [join(dir, 'src/extension.js')], outfile: join(ext, 'panel.js') })
// (the agent is a classic script: the content script is the file itself)
cpSync(join(dir, 'src/agent.js'), join(ext, 'agent.js'))
writeFileSync(join(dist, 'qat-devtools-extension.zip'), zip(ext))

/** a zip of a folder (deflate), with no dependency: what Chrome's "Load unpacked" or a store would take */
function zip(/** @type {string} */ root) {
  /** @type {string[]} */ const files = []
  const walk = (/** @type {string} */ d) => {
    for (const f of readdirSync(d).sort()) {
      const p = join(d, f)
      statSync(p).isDirectory() ? walk(p) : files.push(p)
    }
  }
  walk(root)
  /** @type {Buffer[]} */ const parts = []
  /** @type {Buffer[]} */ const central = []
  let offset = 0
  for (const f of files) {
    const name = Buffer.from(relative(root, f).split('\\').join('/'))
    const data = readFileSync(f)
    const packed = deflateRawSync(data)
    const crc = crc32(data)
    const head = Buffer.alloc(30)
    head.writeUInt32LE(0x04034b50, 0)
    head.writeUInt16LE(20, 4)
    head.writeUInt16LE(8, 8) // deflate
    head.writeUInt16LE(0x21, 12) // (a fixed date: 1980-01-01, so the zip is reproducible)
    head.writeUInt32LE(crc, 14)
    head.writeUInt32LE(packed.length, 18)
    head.writeUInt32LE(data.length, 22)
    head.writeUInt16LE(name.length, 26)
    parts.push(head, name, packed)
    const c = Buffer.alloc(46)
    c.writeUInt32LE(0x02014b50, 0)
    c.writeUInt16LE(20, 4)
    c.writeUInt16LE(20, 6)
    c.writeUInt16LE(8, 10)
    c.writeUInt16LE(0x21, 14)
    c.writeUInt32LE(crc, 16)
    c.writeUInt32LE(packed.length, 20)
    c.writeUInt32LE(data.length, 24)
    c.writeUInt16LE(name.length, 28)
    c.writeUInt32LE(offset, 42)
    central.push(c, name)
    offset += head.length + name.length + packed.length
  }
  const cd = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(cd.length, 12)
  end.writeUInt32LE(offset, 16)
  mkdirSync(dist, { recursive: true })
  return Buffer.concat([...parts, cd, end])
}
