// The layer-discipline lint rule really rejects upward and third-party imports.
import { fileURLToPath } from 'node:url'
import { ESLint } from 'eslint'
import { describe, expect, it } from 'vitest'

// (fileURLToPath, not URL.pathname: that is /C:/… on Windows)
const eslint = new ESLint({ cwd: fileURLToPath(new URL('../..', import.meta.url)) })
async function errors(file: string, code: string) {
  const [r] = await eslint.lintText(code, { filePath: file })
  return r.messages.filter((m) => m.ruleId === 'no-restricted-imports').map((m) => m.message)
}

describe('layer discipline', () => {
  it('the runtime imports nothing but itself', async () => {
    expect(await errors('packages/qat/src/x.ts', "import './reactive'")).toEqual([])
    expect(await errors('packages/qat/src/x.ts', "import 'react'")).toHaveLength(1)
    expect((await errors('packages/qat/src/x.ts', "import '@qatjs/router'"))[0]).toMatch(/layer violation/)
  })
  it('layer 2 may use qat and its own layer, not federate/toolchain/bridges or third parties', async () => {
    expect(await errors('packages/router/src/x.ts', "import { signal } from '@qatjs/core'; import '@qatjs/load'")).toEqual([])
    expect(await errors('packages/router/src/x.ts', "import '@qatjs/federate'")).toHaveLength(1)
    expect(await errors('packages/store/src/x.ts', "import '@qatjs/toolchain/dev'")).toHaveLength(1)
    expect(await errors('packages/form/src/x.ts', "import 'zod'")).toHaveLength(1)
  })
  it('the toolchain may use lower layers and third parties, not bridges', async () => {
    expect(await errors('packages/toolchain/src/x.ts', "import '@qatjs/core'; import '@qatjs/federate'; import 'esbuild'")).toEqual([])
    expect(await errors('packages/toolchain/src/x.ts', "import '@qatjs/bridge-react'")).toHaveLength(1)
  })
})
