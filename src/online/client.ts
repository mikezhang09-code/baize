import type { Seat } from "../engine/types";
import type { JoinReply, TableAction, TableView } from "./protocol";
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

async function post<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(data.error ?? `server answered ${response.status}`);
  return data;
}

export function createTable(server: string, name: string): Promise<JoinReply> {
  return post<JoinReply>(`${server}/api/tables`, { name });
}

export function joinTable(link: TableLink, name: string, token?: string | null, seat?: Seat): Promise<JoinReply> {
  return post<JoinReply>(`${link.server}/api/tables/${link.table}/join`, { name, token: token ?? undefined, seat });
}

export async function sendAction(link: TableLink, token: string, action: TableAction): Promise<string | null> {
  try {
    const reply = await post<{ ok: boolean; error?: string }>(`${link.server}/api/tables/${link.table}/action`, { token, action });
    return reply.ok ? null : reply.error ?? "refused";
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

export type LinkStatus = "connecting" | "live" | "polling" | "lost";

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
  private failures = 0;

  constructor(
    private link: TableLink,
    private token: string,
    private onView: (view: TableView) => void,
    private onStatus: (status: LinkStatus) => void,
  ) {}

  start(): void {
    this.stopped = false;
    this.openStream();
    this.watchdog = window.setInterval(() => this.check(), 5_000);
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
        const response = await fetch(`${this.link.server}/api/tables/${this.link.table}/view?token=${encodeURIComponent(this.token)}`, { cache: "no-store" });
        if (!response.ok) throw new Error(String(response.status));
        this.take((await response.json()) as TableView);
        if (this.poller !== null) this.onStatus("polling");
      } catch {
        this.onStatus("lost");
      }
    };
    void poll();
    this.poller = window.setInterval(() => void poll(), 2_000);
  }
}
