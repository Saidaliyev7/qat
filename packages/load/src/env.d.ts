// SPDX-License-Identifier: MIT
// `import.meta.env.DEV` is set by `qatjs dev` (and by Vite or Vitest); builds define it as false, so dev-only code is removed
interface ImportMeta {
  readonly env?: { readonly DEV?: boolean }
}
