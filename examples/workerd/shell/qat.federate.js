// A federated shell for the edge builds (D207): one remote, examples/federation/account, which the
// harness serves with its own server (on the port the tests picked: QAT_TEST_PORT_WORKERD_ACCOUNT) (its /__qat/fragment). The worker fetches the
// fragment from there; the browser loads the remote's modules from there.
export default {
  name: 'edge-shell',
  remotes: { account: `http://localhost:${process.env.QAT_TEST_PORT_WORKERD_ACCOUNT ?? 4393}/qat.json` },
}
