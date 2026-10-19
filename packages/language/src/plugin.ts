/** The Volar language plugin for `.qx`: each file's virtual code embeds its shadow TSX (qx2tsx). */
import type { CodeMapping, LanguagePlugin, VirtualCode } from '@volar/language-core'
import type {} from '@volar/typescript'
import { qx2tsx, type Diagnostic } from '@qat/compiler'
import type * as ts from 'typescript'

const ALL = { verification: true, completion: true, semantic: true, navigation: true, structure: true, format: true }

export interface QxVirtualCode extends VirtualCode {
  /** the compiler's own diagnostics for the file (syntax, macros, lints) */
  qatDiagnostics: Diagnostic[]
}

const snapshot = (text: string): ts.IScriptSnapshot => ({
  getText: (start, end) => text.slice(start, end),
  getLength: () => text.length,
  getChangeRange: () => undefined,
})

export function createQxVirtualCode(fileName: string, snap: ts.IScriptSnapshot): QxVirtualCode {
  const text = snap.getText(0, snap.getLength())
  const shadow = qx2tsx(text, { filename: fileName })
  return {
    id: 'root',
    languageId: 'qat',
    snapshot: snap,
    mappings: [{ sourceOffsets: [0], generatedOffsets: [0], lengths: [text.length], data: ALL } as CodeMapping],
    embeddedCodes: [{ id: 'tsx', languageId: 'typescriptreact', snapshot: snapshot(shadow.code), mappings: shadow.mappings as CodeMapping[] }],
    qatDiagnostics: shadow.diagnostics,
  }
}

export function createQatLanguagePlugin<T>(asFileName: (id: T) => string): LanguagePlugin<T, QxVirtualCode> {
  return {
    getLanguageId: (id) => (asFileName(id).endsWith('.qx') ? 'qat' : undefined),
    createVirtualCode: (id, languageId, snap) => (languageId === 'qat' ? createQxVirtualCode(asFileName(id), snap) : undefined),
    updateVirtualCode: (id, _old, snap) => createQxVirtualCode(asFileName(id), snap),
    typescript: {
      extraFileExtensions: [{ extension: 'qx', isMixedContent: true, scriptKind: 7 /* Deferred */ }],
      getServiceScript(root) {
        const tsx = root.embeddedCodes?.[0]
        return tsx && { code: tsx, extension: '.tsx', scriptKind: 4 /* TSX */ }
      },
    },
  }
}
