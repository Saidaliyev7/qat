// One shard of a parallel `qatjs check` (typecheck.ts, typeDiagnosticsParallel): the whole program,
// diagnostics of some files only.
import { parentPort, workerData } from 'node:worker_threads'
import { typeDiagnostics } from './typecheck'

parentPort!.postMessage(typeDiagnostics(workerData.project, workerData.root, { only: workerData.only, global: workerData.global }))
