// A Qat remote: its route table, mounted by a shell with remote('payments', './routes').
export default {
  name: 'payments',
  exposes: { './routes': './src/routes.js' },
  // what it expects from the shell (recorded in qat.json; `qat check` on a shell that lacks one fails)
  env: ['PUBLIC_API_URL'],
}
