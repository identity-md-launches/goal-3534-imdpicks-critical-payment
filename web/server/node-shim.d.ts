// Minimal Node declarations for typechecking the indexer without adding @types/node to web/package.json
// (the manifest and lockfile are kept as they were). Only what server/*.ts uses is declared.
declare const process: { env: Record<string, string | undefined>; argv: string[]; pid: number; exit(code?: number): never };
declare module "node:fs" {
  export function readFileSync(p: string, enc: "utf8"): string;
  export function readFileSync(p: string): Uint8Array;
  export function writeFileSync(p: string, data: string | Uint8Array): void;
  export function mkdirSync(p: string, o?: { recursive?: boolean }): void;
  export function renameSync(a: string, b: string): void;
  export function existsSync(p: string): boolean;
  export function readdirSync(p: string): string[];
  const fs: { readFileSync: typeof readFileSync; writeFileSync: typeof writeFileSync; mkdirSync: typeof mkdirSync; renameSync: typeof renameSync; existsSync: typeof existsSync; readdirSync: typeof readdirSync };
  export default fs;
}
declare module "node:path" {
  const path: { dirname(p: string): string; join(...p: string[]): string; resolve(...p: string[]): string; basename(p: string): string; sep: string };
  export default path;
}
declare module "node:http" {
  export type IncomingMessage = { url?: string; method?: string; headers?: Record<string, string | string[] | undefined> };
  export type ServerResponse = { writeHead(code: number, h: Record<string, string | number>): void; end(body?: string | Uint8Array): void };
  const http: { createServer(fn: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>): { listen(port: number, host?: string): void } };
  export default http;
}
declare module "node:crypto" {
  export function createHash(alg: string): { update(s: string): { digest(enc: "hex"): string } };
}
declare module "node:sqlite" {
  type Stmt = { run(...a: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint }; get(...a: unknown[]): unknown; all(...a: unknown[]): unknown[] };
  export class DatabaseSync { constructor(file: string); exec(sql: string): void; prepare(sql: string): Stmt; close(): void }
}
