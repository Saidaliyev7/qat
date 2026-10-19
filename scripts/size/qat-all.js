// size-limit entry: everything the qat package exports, except qat/keep, which moves to @qat/router
// in Phase 3 and is budgeted on its own (DECISIONS D11)
export * from '../../packages/qat/dist/min/index.js'
export * from '../../packages/qat/dist/min/deep.js'
import '../../packages/qat/dist/min/deep-collections.js'
export * from '../../packages/qat/dist/min/element.js'
export * from '../../packages/qat/dist/min/transitions.js'
export * from '../../packages/qat/dist/min/boundary.js'
export * from '../../packages/qat/dist/min/props.js'
export * from '../../packages/qat/dist/min/portal.js'
export * from '../../packages/qat/dist/min/dynamic.js'
export * from '../../packages/qat/dist/min/style.js'
