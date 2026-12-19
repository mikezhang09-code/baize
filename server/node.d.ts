// The project has no Node types; the game server needs only these.
declare module "node:http" {
  export interface IncomingMessage {
    method?: string;
    url?: string;
    headers: Record<string, string | string[] | undefined>;
    on(event: "data", listener: (chunk: Uint8Array) => void): this;
    on(event: "end" | "close" | "error", listener: (...args: unknown[]) => void): this;
    destroy(): void;
  }
  export interface ServerResponse {
    statusCode: number;
    headersSent: boolean;
    writableEnded: boolean;
    setHeader(name: string, value: string | number): void;
    writeHead(status: number, headers?: Record<string, string | number>): this;
    write(chunk: string | Uint8Array): boolean;
    end(chunk?: string | Uint8Array): void;
    flushHeaders?(): void;
    on(event: "close", listener: () => void): this;
  }
  export interface AddressInfo {
    port: number;
  }
  export interface Server {
    listen(port: number, host: string, callback?: () => void): this;
    close(callback?: () => void): void;
    address(): AddressInfo | string | null;
    closeAllConnections?(): void;
  }
  export function createServer(handler: (req: IncomingMessage, res: ServerResponse) => void): Server;
}

declare module "node:fs" {
  export function readFileSync(path: string): Uint8Array;
  export function readFileSync(path: string, encoding: "utf8"): string;
  export function existsSync(path: string): boolean;
  export function statSync(path: string): { isFile(): boolean; isDirectory(): boolean };
}

declare module "node:path" {
  export function join(...parts: string[]): string;
  export function resolve(...parts: string[]): string;
  export function extname(path: string): string;
  export function normalize(path: string): string;
  export const sep: string;
}

declare const process: {
  argv: string[];
  env: Record<string, string | undefined>;
  exit(code?: number): never;
  on(event: "SIGTERM" | "SIGINT", listener: () => void): void;
};
