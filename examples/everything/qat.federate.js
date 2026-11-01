// The shell: three remotes of examples/federation — payments (Qat), ng-orders (Angular),
// vue-widgets (Vue) — each from its qat.json. The tests serve them on ports the system picks
// (QAT_TEST_PORT_FED_<APP>, ../federation/ports.js); outside a test run, their documented ports.
const at = (app, port) => `http://localhost:${process.env[`QAT_TEST_PORT_FED_${app}`] ?? port}/qat.json`

export default () => ({
  name: 'everything',
  remotes: { payments: at('PAYMENTS', 4301), ngorders: at('NG_ORDERS', 4307), vuewidgets: at('VUE_WIDGETS', 4305) },
})
