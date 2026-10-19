// HMR on the server side (additions §2): decides the update kind from a file change and tells the
// page. Filled in with the update kinds; for now every change reloads the page.
export function createHMR({ root, tx, send, hmr }) {
  return {
    change(file) {
      tx.invalidate(file)
      send({ kind: 'reload', file: file.slice(root.length) })
      void hmr
    },
  }
}
