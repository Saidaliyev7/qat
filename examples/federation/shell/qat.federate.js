// The shell: the remotes it boots with (their qat.json). qat dev and qat compress inline the boot
// (@qat/federate) into index.html; it maps the remotes' exposes and one shared qat for everyone.
const at = (name, port) => process.env[`QAT_REMOTE_${name.toUpperCase()}`] ?? `http://localhost:${port}/qat.json`

export default {
  name: 'shop',
  remotes: { payments: at('payments', 4301), account: at('account', 4303), widgets: at('widgets', 4302) },
}
