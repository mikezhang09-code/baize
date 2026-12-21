import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, normalize, resolve } from "node:path";
import { cleanName, type JoinReply, type SeatsPeek } from "../src/online/protocol";
import { isSeat, newToken, parseAction, realClock, Table, TABLE_PACING, type Clock, type Pacing } from "./table";

export interface AppOptions {
  /** Folder with the built page, served at / so friends can open the server's own link. */
  staticDir?: string | null;
  clock?: Clock;
  pacing?: Pacing;
  /** Seconds between keep-alive events on an open stream. */
  heartbeatMs?: number;
  maxTables?: number;
  /** A table nobody has had open for this long is removed. */
  idleTableMs?: number;
  /**
   * After this long with no play at a table, its open pages are told to rest and their
   * streams close, so a forgotten tab doesn't keep a pay-per-use server running. The page
   * shows a Continue button. 0 or unset: never.
   */
  restAfterMs?: number;
  /** How often to look for tables to rest. */
  restCheckMs?: number;
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".json": "application/json",
  ".woff2": "font/woff2",
};

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
};

function tableId(): string {
  // Short enough to read out, long enough not to guess: 10 characters from 32.
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  const bytes = new Uint8Array(10);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, { ...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(text);
}

function readBody(req: IncomingMessage, limit = 8_192): Promise<unknown> {
  return new Promise((done, fail) => {
    const chunks: Uint8Array[] = [];
    let size = 0;
    req.on("data", (chunk: Uint8Array) => {
      size += chunk.length;
      if (size > limit) {
        fail(new Error("too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const text = new TextDecoder().decode(concat(chunks));
      if (!text.trim()) return done({});
      try {
        done(JSON.parse(text) as unknown);
      } catch {
        fail(new Error("bad json"));
      }
    });
    req.on("error", () => fail(new Error("read failed")));
  });
}

function concat(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

export interface App {
  server: Server;
  tables: Map<string, Table>;
  handle(req: IncomingMessage, res: ServerResponse): void;
  /** Close open event streams and stop the sweeper, so tests and shutdowns end cleanly. */
  stop(): void;
}

/**
 * The game server: tables in memory, a JSON API to join and act, and a stream of
 * server-sent events that carries each player's view of their table.
 *
 *   POST /api/tables                {name, seat?}        create a table and sit at it
 *   POST /api/tables/:id/join       {name, seat?, token?} sit, or take your seat back
 *   POST /api/tables/:id/action     {token, action}
 *   GET  /api/tables/:id/seats                           who sits where, before joining
 *   GET  /api/tables/:id/view?token=                     one view, for pages that poll
 *   GET  /api/tables/:id/events?token=                   event stream of views
 *   GET  /api/tables/:id/deals?token=                    the table's finished deals, to replay
 *   GET  /api/health
 */
export function createApp(options: AppOptions = {}): App {
  const clock = options.clock ?? realClock;
  const pacing = options.pacing ?? TABLE_PACING;
  const heartbeatMs = options.heartbeatMs ?? 15_000;
  const maxTables = options.maxTables ?? 200;
  const idleTableMs = options.idleTableMs ?? 6 * 60 * 60 * 1000;
  const staticDir = options.staticDir ? resolve(options.staticDir) : null;
  const restAfterMs = options.restAfterMs ?? 0;
  const tables = new Map<string, Table>();
  /** Each open stream's close, with its table and a close that first tells the page to rest. */
  const streams = new Map<() => void, { table: Table; rest: () => void }>();

  /** No play at this table for restAfterMs. */
  function resting(table: Table): boolean {
    return restAfterMs > 0 && clock.now() - table.lastActive > restAfterMs;
  }

  const rester = restAfterMs > 0
    ? (setInterval(() => {
        for (const { table, rest } of [...streams.values()]) if (resting(table)) rest();
      }, options.restCheckMs ?? 30_000) as unknown as { unref?: () => void })
    : null;
  rester?.unref?.();

  const sweeper = setInterval(() => {
    const now = clock.now();
    for (const [id, table] of tables) {
      if (table.connectedCount() === 0 && now - table.lastActive > idleTableMs) tables.delete(id);
    }
  }, 60_000) as unknown as { unref?: () => void };
  sweeper.unref?.();

  function findTable(id: string): Table | null {
    return tables.get(id) ?? null;
  }

  function openStream(req: IncomingMessage, res: ServerResponse, table: Table, token: string): void {
    res.writeHead(200, {
      ...CORS,
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      // Ask proxies in between not to hold the stream back.
      "X-Accel-Buffering": "no",
    });
    res.flushHeaders?.();
    // A first comment of some size gets past proxies that wait for a full buffer.
    res.write(`:${" ".repeat(2048)}\n\n`);
    res.write("retry: 2000\n\n");
    let sent = -1;
    const push = () => {
      if (res.writableEnded) return;
      const view = table.viewFor(table.seatOf(token) ?? null, token);
      if (view.version === sent) return;
      sent = view.version;
      res.write(`event: view\ndata: ${JSON.stringify(view)}\n\n`);
    };
    const unsubscribe = table.onChange(push);
    const beat = setInterval(() => {
      if (!res.writableEnded) res.write(`event: ping\ndata: ${clock.now()}\n\n`);
    }, heartbeatMs);
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      clearInterval(beat);
      unsubscribe();
      streams.delete(close);
      if (!res.writableEnded) res.end();
      table.link(token, false);
    };
    const rest = () => {
      if (closed) return;
      if (!res.writableEnded) res.write(`event: rest\ndata: ${Math.round(restAfterMs / 60_000)}\n\n`);
      close();
    };
    streams.set(close, { table, rest });
    req.on("close", close);
    res.on("close", close);
    table.link(token, true);
    push();
  }

  function serveStatic(path: string, res: ServerResponse): boolean {
    if (!staticDir) return false;
    let file = normalize(join(staticDir, decodeURIComponent(path)));
    if (!file.startsWith(staticDir)) return false;
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
    if (!existsSync(file) || !statSync(file).isFile()) {
      // Any page path opens the game, so a table link with a path still works.
      file = join(staticDir, "index.html");
      if (!existsSync(file)) return false;
    }
    const type = MIME[extname(file)] ?? "application/octet-stream";
    const cache = file.endsWith("index.html") ? "no-cache" : "public, max-age=3600";
    res.writeHead(200, { "Content-Type": type, "Cache-Control": cache });
    res.end(readFileSync(file));
    return true;
  }

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://table.local");
    const method = req.method ?? "GET";
    if (method === "OPTIONS") {
      res.writeHead(204, CORS);
      res.end();
      return;
    }
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts[0] !== "api") {
      if (method === "GET" && serveStatic(url.pathname, res)) return;
      sendJson(res, 404, { error: "not found" });
      return;
    }
    if (parts[1] === "health" && method === "GET") {
      // "players" counts people at a table right now; the deploy workflow waits while it is above 0.
      let players = 0;
      for (const table of tables.values()) players += table.presentCount();
      sendJson(res, 200, { ok: true, tables: tables.size, players, time: clock.now() });
      return;
    }
    if (parts[1] !== "tables") {
      sendJson(res, 404, { error: "not found" });
      return;
    }
    if (parts.length === 2 && method === "POST") {
      const body = (await readBody(req)) as Record<string, unknown>;
      if (tables.size >= maxTables) {
        sendJson(res, 503, { error: "too many tables" });
        return;
      }
      let id = tableId();
      while (tables.has(id)) id = tableId();
      const table = new Table(id, clock, pacing);
      tables.set(id, table);
      const joined = table.join(cleanName(body.name), isSeat(body.seat) ? body.seat : undefined);
      const reply: JoinReply = { id, token: joined.token, seat: joined.seat };
      sendJson(res, 201, reply);
      return;
    }
    const table = parts[2] ? findTable(parts[2]) : null;
    if (!table) {
      sendJson(res, 404, { error: "no such table" });
      return;
    }
    const verb = parts[3];
    if (verb === "join" && method === "POST") {
      const body = (await readBody(req)) as Record<string, unknown>;
      const token = typeof body.token === "string" ? body.token : undefined;
      const joined = table.join(cleanName(body.name), isSeat(body.seat) ? body.seat : undefined, token);
      const reply: JoinReply = { id: table.id, token: joined.token, seat: joined.seat, ...(joined.pending ? { pending: joined.pending } : {}) };
      sendJson(res, 200, reply);
      return;
    }
    if (verb === "seats" && method === "GET") {
      // Who sits where, so a page can offer the free seats before it joins. Names only.
      const peek: SeatsPeek = { id: table.id, phase: table.phase, seats: table.seatInfo() };
      sendJson(res, 200, peek);
      return;
    }
    if (verb === "action" && method === "POST") {
      const body = (await readBody(req)) as Record<string, unknown>;
      const token = typeof body.token === "string" ? body.token : "";
      const action = parseAction(body.action);
      if (!action) {
        sendJson(res, 400, { error: "bad action" });
        return;
      }
      const result = table.act(token, action);
      sendJson(res, result.ok ? 200 : 409, result);
      return;
    }
    const token = url.searchParams.get("token") ?? "";
    const seat = table.seatOf(token);
    if (seat === undefined) {
      sendJson(res, 403, { error: "unknown player" });
      return;
    }
    if (verb === "view" && method === "GET") {
      // A page coming back counts as play (touch), one that keeps polling unattended does not.
      table.touch(token);
      const view = table.viewFor(seat, token);
      sendJson(res, 200, resting(table) ? { ...view, resting: true } : view);
      return;
    }
    if (verb === "deals" && method === "GET") {
      const deals = table.dealsFor(token);
      if (!deals) {
        sendJson(res, 409, { error: "past deals open again after the practice deal" });
        return;
      }
      sendJson(res, 200, { deals });
      return;
    }
    if (verb === "events" && method === "GET") {
      openStream(req, res, table, token);
      return;
    }
    sendJson(res, 404, { error: "not found" });
  }

  const handle = (req: IncomingMessage, res: ServerResponse): void => {
    route(req, res).catch((error: unknown) => {
      if (!res.headersSent) sendJson(res, 400, { error: error instanceof Error ? error.message : "bad request" });
      else if (!res.writableEnded) res.end();
    });
  };

  const server = createServer(handle);
  return {
    server,
    tables,
    handle,
    stop() {
      clearInterval(sweeper as unknown as number);
      if (rester) clearInterval(rester as unknown as number);
      for (const close of [...streams.keys()]) close();
      server.closeAllConnections?.();
    },
  };
}

export { newToken };
