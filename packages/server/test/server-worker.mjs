// The server of a test, in its own thread: its own module graph (its own `qat`, its renderer), as
// a server process would be. Messages: { id, url, headers } → { id, status, headers, body }.
import { pathToFileURL } from 'node:url'
import { parentPort, workerData } from 'node:worker_threads'

const { createHandler } = await import('@qatjs/server')
const { withDelta } = await import('@qatjs/server/delta')
// (a file URL: a Windows path is not an import specifier)
const app = (await import(pathToFileURL(workerData.entry).href)).default
const options = { app, template: workerData.template, mode: 'server' }
const handler = withDelta(createHandler(options), options)
parentPort.on('message', async ({ id, url, headers }) => {
  const res = await handler(new Request(url, { headers }))
  parentPort.postMessage({ id, status: res.status, headers: Object.fromEntries(res.headers), body: res.status === 204 ? '' : await res.text() })
})
parentPort.postMessage('ready')
