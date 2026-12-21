import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { JoinReply, TableView } from "../src/online/protocol";
import { createApp, type App } from "../server/app";
import { TableFeed, type LinkStatus } from "../src/online/client";

/**
 * A pay-per-use host (Cloud Run) bills while any page holds a stream open, so a table
 * with no play for a long while tells its pages to rest, and they stop until a tap.
 */

const FAST = { shuffleMs: 5, callMs: 5, cardMs: 5, trickMs: 5, graceMs: 30_000 };
const REST_MS = 400;

let app: App;
let base = "";

beforeAll(async () => {
  app = createApp({ pacing: FAST, heartbeatMs: 100, restAfterMs: REST_MS, restCheckMs: 50 });
  await new Promise<void>((done) => app.server.listen(0, "127.0.0.1", () => done()));
  const address = app.server.address();
  base = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
});

afterAll(async () => {
  app.stop();
  await new Promise<void>((done) => app.server.close(() => done()));
});

const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

async function newTable(): Promise<JoinReply> {
  const response = await fetch(`${base}/api/tables`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "Mike" }) });
  return (await response.json()) as JoinReply;
}

/** Read a stream to its end and list its event names. */
async function readStream(id: string, token: string, limitMs: number): Promise<{ events: string[]; ended: boolean; restData: string | null }> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), limitMs);
  const events: string[] = [];
  let restData: string | null = null;
  let ended = false;
  try {
    const response = await fetch(`${base}/api/tables/${id}/events?token=${token}`, { signal: abort.signal });
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) {
        ended = true;
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      let cut: number;
      while ((cut = buffer.indexOf("\n\n")) >= 0) {
        const block = buffer.slice(0, cut);
        buffer = buffer.slice(cut + 2);
        const event = /^event: (\w+)$/m.exec(block)?.[1];
        if (event) events.push(event);
        if (event === "rest") restData = /^data: (.*)$/m.exec(block)?.[1] ?? null;
      }
    }
  } catch {
    /* aborted at the limit */
  } finally {
    clearTimeout(timer);
  }
  return { events, ended, restData };
}

describe("a table with no play rests its pages", () => {
  it("closes the stream with a rest event once nothing has happened for a while", async () => {
    const table = await newTable();
    const started = Date.now();
    const result = await readStream(table.id, table.token, 5_000);
    expect(result.ended).toBe(true);
    expect(result.events[0]).toBe("view");
    expect(result.events.at(-1)).toBe("rest");
    expect(Date.now() - started).toBeGreaterThanOrEqual(REST_MS);
    expect(result.events).toContain("ping");
  });

  it("listens again when the page comes back, since opening the stream counts as play", async () => {
    const table = await newTable();
    await readStream(table.id, table.token, 5_000);
    const again = await readStream(table.id, table.token, REST_MS / 2);
    expect(again.events[0]).toBe("view");
    expect(again.events).not.toContain("rest");
  });

  it("tells a page that only polls to rest, but not one that just came back", async () => {
    const table = await newTable();
    const view = async () => (await (await fetch(`${base}/api/tables/${table.id}/view?token=${table.token}`)).json()) as TableView;
    expect((await view()).resting).toBeUndefined();
    // Keep polling every 100 ms, as an unattended page would, with no play.
    let resting = false;
    for (let i = 0; i < 20 && !resting; i++) {
      await sleep(100);
      resting = (await view()).resting === true;
    }
    expect(resting).toBe(true);
    // Back after a few seconds away: the table wakes.
    await sleep(6_200);
    expect((await view()).resting).toBeUndefined();
  }, 15_000);

  it("never rests when the option is off", async () => {
    const plain = createApp({ pacing: FAST, heartbeatMs: 100, restCheckMs: 50 });
    await new Promise<void>((done) => plain.server.listen(0, "127.0.0.1", () => done()));
    const address = plain.server.address();
    const url = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
    try {
      const created = (await (await fetch(`${url}/api/tables`, { method: "POST", body: JSON.stringify({ name: "A" }) })).json()) as JoinReply;
      const abort = new AbortController();
      setTimeout(() => abort.abort(), REST_MS * 2);
      let text = "";
      try {
        const response = await fetch(`${url}/api/tables/${created.id}/events?token=${created.token}`, { signal: abort.signal });
        const reader = response.body!.getReader();
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          text += new TextDecoder().decode(value);
        }
      } catch {
        /* aborted */
      }
      expect(text).toContain("event: view");
      expect(text).not.toContain("event: rest");
    } finally {
      plain.stop();
      await new Promise<void>((done) => plain.server.close(() => done()));
    }
  });
});

/** Enough of EventSource for TableFeed. */
class FakeSource {
  static last: FakeSource | null = null;
  closed = false;
  onerror: (() => void) | null = null;
  private listeners = new Map<string, ((event: { data: string }) => void)[]>();
  constructor(readonly url: string) {
    FakeSource.last = this;
  }
  addEventListener(name: string, fn: (event: { data: string }) => void): void {
    this.listeners.set(name, [...(this.listeners.get(name) ?? []), fn]);
  }
  emit(name: string, data = ""): void {
    for (const fn of this.listeners.get(name) ?? []) fn({ data });
  }
  close(): void {
    this.closed = true;
  }
}

describe("the page's table feed", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("stops on a rest event, does not reopen by itself, and starts again on request", () => {
    vi.useFakeTimers();
    vi.stubGlobal("EventSource", FakeSource);
    vi.stubGlobal("window", globalThis);
    const statuses: LinkStatus[] = [];
    const feed = new TableFeed({ server: "https://example.test", table: "abcd2345" }, "tok", () => {}, (status) => statuses.push(status));
    feed.start();
    const first = FakeSource.last!;
    first.emit("ping");
    expect(statuses.at(-1)).toBe("live");
    first.emit("rest", "60");
    expect(first.closed).toBe(true);
    expect(feed.resting).toBe(true);
    expect(statuses.at(-1)).toBe("asleep");
    // The watchdog would reopen a silent stream; a resting feed stays shut.
    vi.advanceTimersByTime(60_000);
    expect(FakeSource.last).toBe(first);
    feed.start();
    expect(feed.resting).toBe(false);
    expect(FakeSource.last).not.toBe(first);
    feed.stop();
  });
});

describe("choosing the game server under Play with friends", () => {
  it("offers Google Cloud and the Prized box, and marks the one in the field", async () => {
    const { freshModel } = await import("../src/ui/model");
    const { friendsOverlay } = await import("../src/ui/onlineView");
    const { KNOWN_SERVERS } = await import("../src/online/config");
    const model = freshModel();
    model.lang = "en";
    model.friends = { server: "https://baize-prized.companyresearch.org", name: "Mike", error: null, busy: false };
    const html = friendsOverlay(model);
    expect(KNOWN_SERVERS.map((s) => s.url)).toEqual(["https://baize.companyresearch.org", "https://baize-prized.companyresearch.org"]);
    expect(html).toContain('data-server="https://baize.companyresearch.org" aria-pressed="false"');
    expect(html).toContain('data-server="https://baize-prized.companyresearch.org" aria-pressed="true"');
    expect(html).toContain("Google Cloud");
    expect(html).toContain("Prized box");
  });
});
