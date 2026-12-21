import type { Seat } from "../engine/types";
import type { JoinReply, SeatsPeek, TableAction, TableView } from "./protocol";
import { DEFAULT_SERVER } from "./config";

/** Where a table link points: the game server and the table on it. */
export interface TableLink {
  server: string;
  table: string;
}

/** Read ?table=…&server=… from the page address. Without a table it is the solo game. */
export function linkFromUrl(href: string): TableLink | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  const table = url.searchParams.get("table");
  if (!table || !/^[a-z0-9]{4,32}$/.test(table)) return null;
  const server = cleanServer(url.searchParams.get("server") ?? "") || defaultServer(url);
  if (!server) return null;
  return { server, table };
}

/** The address friends open: this page, with the table and the server in it. */
export function shareUrl(pageHref: string, link: TableLink): string {
  const url = new URL(pageHref);
  url.hash = "";
  url.search = "";
  url.searchParams.set("table", link.table);
  if (link.server !== url.origin) url.searchParams.set("server", link.server);
  return url.toString();
}

/** The page address with the table taken out, for going back to the solo game. */
export function soloUrl(pageHref: string): string {
  const url = new URL(pageHref);
  url.searchParams.delete("table");
  url.searchParams.delete("server");
  return url.toString();
}

/** An https address with no path, or an http one on this computer for testing. */
export function cleanServer(raw: string): string {
  const text = raw.trim().replace(/\/+$/, "");
  if (!text) return "";
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return "";
  }
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) return "";
  return url.origin;
}

const SERVER_KEY = "baize-server";

/**
 * The server to suggest: the one used last, else the one this page came from when
 * the server serves the page itself, else the built-in one.
 */
export function defaultServer(page: URL): string {
  try {
    const saved = cleanServer(localStorage.getItem(SERVER_KEY) ?? "");
    if (saved) return saved;
  } catch {
    /* private mode */
  }
  if (!page.hostname.endsWith("github.io") && (page.protocol === "https:" || page.hostname === "localhost" || page.hostname === "127.0.0.1")) {
    if (page.pathname === "/" || page.pathname === "/index.html") return page.origin;
  }
  return cleanServer(DEFAULT_SERVER);
}

export function rememberServer(server: string): void {
  try {
    localStorage.setItem(SERVER_KEY, server);
  } catch {
    /* private mode */
  }
}

function tokenKey(link: TableLink): string {
  return `baize-seat:${link.server}:${link.table}`;
}

export function savedToken(link: TableLink): string | null {
  try {
    return localStorage.getItem(tokenKey(link));
  } catch {
    return null;
  }
}

export function saveToken(link: TableLink, token: string): void {
  try {
    localStorage.setItem(tokenKey(link), token);
  } catch {
    /* private mode */
  }
}

const LAST_TABLE = "baize-last-table";

/** Remember the table last sat at, so the first page can offer a way back to it. */
export function saveLastTable(link: TableLink): void {
  try {
    localStorage.setItem(LAST_TABLE, JSON.stringify({ server: link.server, table: link.table }));
  } catch {
    /* private mode */
  }
}

/** The table last sat at, if its link still reads as one. */
export function lastTable(): TableLink | null {
  try {
    const raw = localStorage.getItem(LAST_TABLE);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<TableLink>;
    const server = cleanServer(String(parsed.server ?? ""));
    const table = String(parsed.table ?? "");
    if (!server || !/^[a-z0-9]{4,32}$/.test(table)) return null;
    return { server, table };
  } catch {
    return null;
  }
}

export function forgetLastTable(): void {
  try {
    localStorage.removeItem(LAST_TABLE);
  } catch {
    /* private mode */
  }
}

export function savedName(): string {
  try {
    return localStorage.getItem("baize-nickname") ?? "";
  } catch {
    return "";
  }
}

export function saveName(name: string): void {
  try {
    localStorage.setItem("baize-nickname", name);
  } catch {
    /* private mode */
  }
}

/**
 * Why the game server could not answer for now. "waking": Instabox is resuming a paused
 * machine, which takes a few seconds. "resting": the free plan's cooldown after a long
 * run, which lasts minutes. The tables stay on the server either way.
 */
export type ServerPause = "waking" | "resting";

/** A failed request to the game server, with the status (0 when no answer came at all). */
export class ServerError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly pause: ServerPause | null,
  ) {
    super(message);
  }
}

/** Read Instabox's answers for a paused machine apart from the game server's own refusals. */
export function pauseFor(status: number, body: string): ServerPause | null {
  if (/cooldown/i.test(body)) return "resting";
  if (status === 0) return "waking";
  if (status === 502 || status === 503 || status === 504) return /too many tables/.test(body) ? null : "waking";
  if (status === 409 && /operation_conflict|waking|resum/i.test(body)) return "waking";
  return null;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch (error) {
    throw new ServerError(error instanceof Error ? error.message : String(error), 0, "waking");
  }
  const text = await response.text().catch(() => "");
  let data: (T & { error?: string }) | Record<string, never> = {};
  try {
    data = JSON.parse(text) as T & { error?: string };
  } catch {
    /* not JSON: Instabox's own page */
  }
  if (!response.ok) {
    const message = typeof (data as { error?: unknown }).error === "string" ? (data as { error: string }).error : `server answered ${response.status}`;
    throw new ServerError(message, response.status, pauseFor(response.status, text));
  }
  return data as T;
}

function post<T>(url: string, body: unknown): Promise<T> {
  return request<T>(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

export interface WakeOptions {
  /** How long to keep trying while the server wakes. */
  waitMs?: number;
  /** Retry when no answer came at all; off for actions, which may have reached the table. */
  retryNoAnswer?: boolean;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

/**
 * Run a request, and while Instabox wakes the machine, tell the page and try again every
 * few seconds. A cooldown is told at once and not waited out, since it lasts minutes.
 */
export async function withWake<T>(task: () => Promise<T>, onPause: (pause: ServerPause) => void, options: WakeOptions = {}): Promise<T> {
  const waitMs = options.waitMs ?? 90_000;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
  const now = options.now ?? (() => Date.now());
  const started = now();
  for (;;) {
    try {
      return await task();
    } catch (error) {
      if (!(error instanceof ServerError) || !error.pause) throw error;
      onPause(error.pause);
      const retry = error.pause === "waking" && (options.retryNoAnswer !== false || error.status !== 0);
      if (!retry || now() - started >= waitMs) throw error;
      await sleep(3_000);
    }
  }
}

export function createTable(server: string, name: string, onPause: (pause: ServerPause) => void = () => {}): Promise<JoinReply> {
  return withWake(() => post<JoinReply>(`${server}/api/tables`, { name }), onPause);
}

export function joinTable(link: TableLink, name: string, token?: string | null, seat?: Seat, onPause: (pause: ServerPause) => void = () => {}): Promise<JoinReply> {
  // Without a token, a join that got no answer may already hold a seat: don't take a second.
  return withWake(() => post<JoinReply>(`${link.server}/api/tables/${link.table}/join`, { name, token: token ?? undefined, seat }), onPause, {
    retryNoAnswer: Boolean(token),
  });
}

/** Who sits where at a table, to offer the free seats before joining. Waits while the server wakes. */
export function peekSeats(link: TableLink, onPause: (pause: ServerPause) => void = () => {}): Promise<SeatsPeek> {
  return withWake(() => request<SeatsPeek>(`${link.server}/api/tables/${link.table}/seats`), onPause);
}

/** The table's finished deals, newest first, as the server keeps them. The page checks each one. */
export async function fetchDeals(link: TableLink, token: string): Promise<unknown[]> {
  const reply = await withWake(
    () => request<{ deals?: unknown }>(`${link.server}/api/tables/${link.table}/deals?token=${encodeURIComponent(token)}`),
    () => {},
    { waitMs: 20_000 },
  );
  return Array.isArray(reply.deals) ? reply.deals : [];
}

/** What went wrong with an action: the server's refusal, or the server pausing. */
export interface ActionProblem {
  message: string;
  pause: ServerPause | null;
}

export async function sendAction(link: TableLink, token: string, action: TableAction): Promise<ActionProblem | null> {
  try {
    const reply = await withWake(() => post<{ ok: boolean; error?: string }>(`${link.server}/api/tables/${link.table}/action`, { token, action }), () => {}, {
      waitMs: 45_000,
      retryNoAnswer: false,
    });
    return reply.ok ? null : { message: reply.error ?? "refused", pause: null };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (error instanceof ServerError && error.status !== 0 && error.pause) return { message, pause: error.pause };
    return { message, pause: null };
  }
}

/** "asleep": the table had no play for a long while, so the page stopped listening until Continue. */
export type LinkStatus = "connecting" | "live" | "polling" | "lost" | "asleep" | ServerPause;

/**
 * Keep a table's view coming. A stream of server-sent events is tried first; if it
 * goes quiet (some proxies hold a stream back), the page asks for the view every two
 * seconds while it keeps trying the stream.
 */
export class TableFeed {
  private source: EventSource | null = null;
  private lastHeard = 0;
  private version = -1;
  private watchdog: number | null = null;
  private poller: number | null = null;
  private stopped = false;
  private asleep = false;
  private failures = 0;

  constructor(
    private link: TableLink,
    private token: string,
    private onView: (view: TableView) => void,
    private onStatus: (status: LinkStatus) => void,
  ) {}

  start(): void {
    this.stop();
    this.stopped = false;
    this.asleep = false;
    this.failures = 0;
    this.openStream();
    this.watchdog = window.setInterval(() => this.check(), 5_000);
  }

  /** The table went quiet for long enough that the server asked the page to rest. */
  get resting(): boolean {
    return this.asleep;
  }

  private rest(): void {
    this.stop();
    this.asleep = true;
    this.onStatus("asleep");
  }

  stop(): void {
    this.stopped = true;
    this.source?.close();
    this.source = null;
    if (this.watchdog !== null) window.clearInterval(this.watchdog);
    if (this.poller !== null) window.clearInterval(this.poller);
    this.watchdog = null;
    this.poller = null;
  }

  private openStream(): void {
    if (this.stopped || typeof EventSource === "undefined") {
      this.startPolling();
      return;
    }
    this.onStatus("connecting");
    const url = `${this.link.server}/api/tables/${this.link.table}/events?token=${encodeURIComponent(this.token)}`;
    const source = new EventSource(url);
    this.source = source;
    this.lastHeard = Date.now();
    source.addEventListener("view", (event) => {
      this.heard();
      this.take(JSON.parse((event as MessageEvent<string>).data) as TableView);
    });
    source.addEventListener("ping", () => this.heard());
    // The server closes the stream after a long spell with no play; don't let the browser reopen it.
    source.addEventListener("rest", () => {
      if (this.source === source) this.rest();
    });
    source.onerror = () => {
      if (this.source !== source) return;
      this.failures += 1;
      // The browser retries by itself; after a few failures, poll as well.
      if (this.failures >= 3) this.startPolling();
      else this.onStatus("connecting");
    };
  }

  private heard(): void {
    this.lastHeard = Date.now();
    this.failures = 0;
    if (this.poller !== null) {
      window.clearInterval(this.poller);
      this.poller = null;
    }
    this.onStatus("live");
  }

  private take(view: TableView): void {
    if (view.version < this.version) return;
    this.version = view.version;
    this.onView(view);
  }

  /** A stream silent for 40 s has stalled somewhere: reopen it and poll meanwhile. */
  private check(): void {
    if (this.stopped) return;
    if (Date.now() - this.lastHeard > 40_000) {
      this.source?.close();
      this.source = null;
      this.startPolling();
      this.openStream();
    }
  }

  private startPolling(): void {
    if (this.stopped || this.poller !== null) return;
    this.onStatus("polling");
    const poll = async () => {
      try {
        const view = await request<TableView>(`${this.link.server}/api/tables/${this.link.table}/view?token=${encodeURIComponent(this.token)}`, { cache: "no-store" });
        if (this.stopped) return;
        if (view.resting) {
          this.rest();
          return;
        }
        this.take(view);
        if (this.poller !== null) this.onStatus("polling");
      } catch (error) {
        // No answer at all is the player's own connection; Instabox pausing answers 503 or 409.
        const pause = error instanceof ServerError && error.status !== 0 ? error.pause : null;
        this.onStatus(pause ?? "lost");
      }
    };
    void poll();
    this.poller = window.setInterval(() => void poll(), 2_000);
  }
}
