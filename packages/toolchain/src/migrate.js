// `qat migrate` (main spec §9, additions §3): React → Qat. Arrives in Phase 4; the target is decided
// now: standard `.tsx` first (`to: 'tsx'`, the smaller diff from React `.tsx`), `.qx` with --to qx.

/** @param {string} dir  @param {{ to: 'tsx' | 'qx' }} options  @returns {number} exit code */
export function migrate(dir, options) {
  if (options.to !== 'tsx' && options.to !== 'qx') {
    console.error(`qat migrate: --to must be tsx or qx (got ${options.to})`)
    return 1
  }
  console.error(`qat migrate ${dir} --to ${options.to}: not available yet (Phase 4)`)
  return 1
}
