/** compiled output with qat's effect and watch imported from the counter */
export function countable(code: string, counter?: string): string
/** a .qx/.tsx source compiled for a test: recording (graph ids), effects counted */
export function compileForTest(source: string, filename: string, record: string, counter?: string, options?: Record<string, unknown>): { code: string; map: unknown }
