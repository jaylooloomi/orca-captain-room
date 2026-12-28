// Type-only declarations for the few Node APIs this plugin calls. Orca runs the real Node
// modules; these only let `tsc` check the code without adding @types/node to the plugin.
declare module 'node:child_process' {
  export function execFile(
    file: string,
    args: readonly string[],
    options: { windowsHide?: boolean; timeout?: number; maxBuffer?: number },
    callback: (error: { code?: string | number; killed?: boolean } | null, stdout: unknown, stderr: unknown) => void
  ): unknown
}

declare module 'node:fs' {
  export function existsSync(path: string): boolean
  export function readdirSync(path: string, options: { withFileTypes: true }): { name: string; isDirectory(): boolean }[]
  export function readFileSync(path: string, encoding: 'utf8'): string
  export function readFileSync(path: string): { toString(encoding: 'base64'): string }
  export function statSync(path: string): { size: number }
}

declare module 'node:os' {
  export function homedir(): string
}

declare module 'node:path' {
  export function join(...parts: string[]): string
}

declare const process: { env: Record<string, string | undefined>; platform: string; versions: Record<string, string | undefined> }

// Used by the tests only (temporary folders and a small SQLite file).
declare module 'node:fs' {
  export function mkdtempSync(prefix: string): string
  export function mkdirSync(path: string, options?: { recursive?: boolean }): unknown
  export function writeFileSync(path: string, data: string | Uint8Array): void
  export function rmSync(path: string, options?: { recursive?: boolean; force?: boolean }): void
}

declare module 'node:os' {
  export function tmpdir(): string
}

declare module 'node:sqlite' {
  export class DatabaseSync {
    constructor(path: string, options?: { readOnly?: boolean })
    exec(sql: string): void
    prepare(sql: string): { all(...params: unknown[]): unknown[]; run(...params: unknown[]): unknown }
    close(): void
  }
}
