// A Qat remote: its route table, mounted by a shell with remote('payments', './routes').
export default {
  name: 'payments',
  // (a server entry too: shells render its routes on their servers, additions §6.2.0)
  exposes: { './routes': { client: './src/routes.js', server: './src/routes.js' } },
  // what it expects from the shell (recorded in qat.json; `qatjs check` on a shell that lacks one fails)
  env: ['PUBLIC_API_URL'],
}
