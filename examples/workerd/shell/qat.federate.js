// A federated shell for the edge builds (D207): one remote, examples/federation/account, which the
// harness serves on 4393 with its own server (its /__qat/fragment). The worker fetches the
// fragment from there; the browser loads the remote's modules from there.
export default {
  name: 'edge-shell',
  remotes: { account: 'http://localhost:4393/qat.json' },
}
