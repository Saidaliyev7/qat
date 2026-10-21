// A Qat remote with a server entry (additions §6.2.0): `qat federate` builds it for shells' servers
// too, and dist/server/entry.mjs, its own server, answers a shell's fragment requests (`ssr:
// 'fragment'`): `qat preview account` serves it.
export default {
  name: 'account',
  exposes: { './routes': { client: './src/routes.js', server: './src/routes.js' } },
}
