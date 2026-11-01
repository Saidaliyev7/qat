// dev.md:106 — qat dev cold start on examples/shop (ready ms), 5 runs
const root = new URL('../../../../', import.meta.url).pathname
const { dev } = await import(root + 'packages/toolchain/src/dev.js')
for (let i = 0; i < 5; i++) {
  const s = await dev({ root: root + 'examples/shop', port: 5900 + i, log: () => {} })
  console.log('ready', s.ready)
  await s.close()
}
process.exit(0)
