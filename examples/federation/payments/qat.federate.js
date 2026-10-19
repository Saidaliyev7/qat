// A Qat remote: its route table, mounted by a shell with remote('payments', './routes').
export default {
  name: 'payments',
  exposes: { './routes': './src/routes.js' },
}
