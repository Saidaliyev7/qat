// The shell: the remotes it boots with (their qat.json). qat dev and qat compress inline the boot
// (@qat/federate) into index.html; it maps the remotes' exposes and one shared qat for everyone.
// In dev, `qat dev --remote payments=http://localhost:5174` or PUBLIC_QAT_REMOTE_PAYMENTS in
// .env.development points a remote elsewhere; `overrides` lets `qat dev --shell` (run in a remote)
// do the same on a built shell, for whoever has the token. `env` lists what the remotes get.
export default ({ env }) => ({
  name: 'shop',
  remotes: { payments: 'http://localhost:4301/qat.json', account: 'http://localhost:4303/qat.json', widgets: 'http://localhost:4302/qat.json', ngwidgets: 'http://localhost:4304/qat.json' },
  overrides: { token: env.PUBLIC_QAT_OVERRIDE_TOKEN },
  // what remotes may read with inject(ShellEnv): nothing else of the shell's env reaches them
  env: ['PUBLIC_API_URL'],
})
