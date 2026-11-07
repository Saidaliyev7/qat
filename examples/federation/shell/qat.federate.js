// The shell: the remotes it boots with (their qat.json). qatjs dev and qatjs compress inline the boot
// (@qatjs/federate) into index.html; it maps the remotes' exposes and one shared qat for everyone.
// In dev, `qatjs dev --remote payments=http://localhost:5174` or PUBLIC_QAT_REMOTE_PAYMENTS in
// .env.development points a remote elsewhere; `overrides` lets `qatjs dev --shell` (run in a remote)
// do the same on a built shell, for whoever has the token. `env` lists what the remotes get.
// (the federation tests serve each remote on a port the system picks: QAT_TEST_PORT_FED_<APP>, ../ports.js)
const at = (app, port) => `http://localhost:${process.env[`QAT_TEST_PORT_FED_${app}`] ?? port}/qat.json`

export default ({ env }) => ({
  name: 'shop',
  remotes: { payments: at('PAYMENTS', 4301), account: at('ACCOUNT', 4303), widgets: at('WIDGETS', 4302), ngwidgets: at('ANGULAR_WIDGETS', 4304), vuewidgets: at('VUE_WIDGETS', 4305), vuedates: at('VUE_DATES', 4306), ngorders: at('NG_ORDERS', 4307) },
  overrides: { token: env.PUBLIC_QAT_OVERRIDE_TOKEN },
  // what remotes may read with inject(ShellEnv): nothing else of the shell's env reaches them
  env: ['PUBLIC_API_URL'],
})
