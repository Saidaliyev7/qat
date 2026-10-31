// SPDX-License-Identifier: MIT
/** a schema violation: where (a JSON pointer) and what */
export interface SchemaError {
  path: string
  message: string
}

/** the formats with a schema */
export type Name = 'qat' | 'env' | 'csp' | 'audit' | 'core' | 'manifest' | 'routes' | 'cache' | 'report' | 'proof' | 'check' | 'unused' | 'explain' | 'variables' | 'vitals' | 'shake' | 'shake-report' | 'audience' | 'i18n' | 'messages' | 'migrate-config' | 'static' | 'fragment' | 'upgrade-ledger' | 'upgrade' | 'versions' | 'graph' | 'budget' | 'snapshot' | 'sequence' | 'policy'

/** where every schema lives: `${BASE}<name>/v<n>.json` */
export declare const BASE: 'https://qat.dev/schema/'
/** every schema by name and version: `SCHEMAS.qat[1]` */
export declare const SCHEMAS: Readonly<Record<Name, Readonly<Record<number, any>>>>
/** the current version of each format */
export declare const CURRENT: Readonly<Record<Name, number>>
/** names taken for formats that do not exist yet (none since Phase 8's `snapshot`) */
export declare const RESERVED: readonly string[]

/** an unreadable file: unknown or reserved name, a version newer than this reader, or not valid */
export declare class QatSchemaError extends Error {
  errors: SchemaError[]
  constructor(message: string, errors?: SchemaError[])
}

/**
 * The URL a file's `$schema` holds.
 * @example schemaURL('qat') // 'https://qat.dev/schema/qat/v1.json'
 */
export declare function schemaURL(name: Name | (string & {}), version?: number): string
/** the JSON Schema document of a format (current version by default) */
export declare function schemaOf(name: Name | (string & {}), version?: number): any
/**
 * What an emitter writes: the format's data with `$schema` and `version` first (a bare array or
 * map — check, explain, variables, cache — under its key).
 * @example JSON.stringify(stamp('csp', cspOf(html)))
 */
export declare function stamp<T>(name: Name, body: T): { $schema: string; version: number } & (T extends readonly unknown[] ? Record<string, T> : T)
/** which format and version a parsed file is (an unversioned one is v0) */
export declare function identify(json: unknown, name?: Name | (string & {})): { name: string; version: number }
/**
 * Read any version of a Qat file (or its text) and return it in the current shape, validated.
 * @example readManifest({ name: 'pay', exposes: {}, shared: {} }, 'qat')
 */
export declare function readManifest(json: unknown, name?: Name | (string & {})): any
/** validate a file as it is against the schema its `$schema` names; `[]` means valid */
export declare function validate(json: unknown, name?: Name | (string & {})): SchemaError[]
/** validate a value against any schema of the supported subset */
export declare function validateSchema(schema: any, value: unknown): SchemaError[]
