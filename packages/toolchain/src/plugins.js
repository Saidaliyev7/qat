// Plugins (Phase 4): Rollup-compatible plugins listed in package.json "qat": { "plugins": [...] }.
// Filled in by the Vite/Rollup adapter; without plugins every hook passes the input through.
export async function createPlugins(root, { command, mode }) {
  void root, command, mode
  return {
    list: [],
    rollup: [],
    load: async () => null,
    transform: async () => null,
    html: async (html) => html,
    css: async (css) => css,
  }
}
