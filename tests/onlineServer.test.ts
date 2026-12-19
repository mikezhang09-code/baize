import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isLegalCall, legalCalls, turnOf } from "../src/engine/auction";
import { legalPlays } from "../src/engine/play";
import { SEATS, type Seat } from "../src/engine/types";
import { isHidden, type JoinReply, type SeatsPeek, type TableAction, type TableView } from "../src/online/protocol";
import { createApp, type App } from "../server/app";

const FAST = { shuffleMs: 5, callMs: 5, cardMs: 5, trickMs: 5, graceMs: 30_000 };

let app: App;
let base = "";

beforeAll(async () => {
  app = createApp({ pacing: FAST, heartbeatMs: 200 });
  await new Promise<void>((done) => app.server.listen(0, "127.0.0.1", () => done()));
  const address = app.server.address();
  base = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
});

afterAll(async () => {
  app.stop();
  await new Promise<void>((done) => app.server.close(() => done()));
});

async function post<T>(path: string, body: unknown): Promise<{ status: number; body: T; headers: Headers }> {
  const response = await fetch(`${base}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: response.status, body: (await response.json()) as T, headers: response.headers };
}

/** A player's page: an open event stream that keeps the latest view it was sent. */
class Player {
  latest: TableView | null = null;
  events = 0;
  pings = 0;
  private abort = new AbortController();
  private closed: Promise<void> = Promise.resolve();

  constructor(
    readonly table: string,
    readonly token: string,
  ) {}

  async open(): Promise<void> {
    const response = await fetch(`${base}/api/tables/${this.table}/events?token=${this.token}`, { signal: this.abort.signal });
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    this.closed = (async () => {
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) return;
          buffer += decoder.decode(value, { stream: true });
          let cut: number;
          while ((cut = buffer.indexOf("\n\n")) >= 0) {
            const block = buffer.slice(0, cut);
            buffer = buffer.slice(cut + 2);
            const event = /^event: (\w+)$/m.exec(block)?.[1];
            const data = /^data: (.*)$/m.exec(block)?.[1];
            if (event === "view" && data) {
              this.latest = JSON.parse(data) as TableView;
              this.events += 1;
            }
            if (event === "ping") this.pings += 1;
          }
        }
      } catch {
        /* aborted */
      }
    })();
    await waitFor(() => this.latest !== null);
  }

  close(): Promise<void> {
    this.abort.abort();
    return this.closed;
  }

  act(action: TableAction) {
    return post<{ ok: boolean; error?: string }>(`/api/tables/${this.table}/action`, { token: this.token, action });
  }
}

async function waitFor(test: () => boolean, ms = 20_000): Promise<void> {
  const end = Date.now() + ms;
  while (!test()) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((done) => setTimeout(done, 5));
  }
}

/** The decision this page's player owes now, if any. */
function due(view: TableView): TableAction | null {
  const seat = view.you;
  if (!seat) return null;
  if (view.phase === "bid" && view.auction && !view.auction.finished && turnOf(view.auction) === seat) {
    const pass = { type: "pass" } as const;
    return { type: "call", call: isLegalCall(view.auction, pass) ? pass : legalCalls(view.auction)[0]! };
  }
  if (view.phase === "play" && view.play && !view.play.finished) {
    const turn = view.play.turn;
    const decider = turn === view.play.dummy ? view.play.contract.declarer : turn;
    if (decider === seat) return { type: "card", card: legalPlays(view.play, turn)[0]! };
  }
  return null;
}

function shownSeats(view: TableView): Seat[] {
  const hands = view.play && (view.phase === "play" || view.phase === "resolve") ? view.play.hands : view.hands!;
  return SEATS.filter((seat) => hands[seat].some((card) => !isHidden(card)));
}

describe("game server", () => {
  it("answers a health check and refuses unknown tables and players", async () => {
    const health = await fetch(`${base}/api/health`);
    expect(health.status).toBe(200);
    expect(((await health.json()) as { ok: boolean }).ok).toBe(true);
    expect((await fetch(`${base}/api/tables/nosuchtable/view?token=x`)).status).toBe(404);
    const made = await post<JoinReply>("/api/tables", { name: "Mike" });
    expect((await fetch(`${base}/api/tables/${made.body.id}/view?token=wrong`)).status).toBe(403);
    const preflight = await fetch(`${base}/api/tables`, { method: "OPTIONS" });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-methods")).toContain("POST");
    const bad = await post<{ error: string }>(`/api/tables/${made.body.id}/action`, { token: made.body.token, action: { type: "fly" } });
    expect(bad.status).toBe(400);
  });

  it("lets two players at one table play a deal with two robots, each seeing only their own cards", async () => {
    const made = await post<JoinReply>("/api/tables", { name: "Mike" });
    expect(made.status).toBe(201);
    expect(made.headers.get("access-control-allow-origin")).toBe("*");
    expect(made.body.seat).toBe("S");
    const joined = await post<JoinReply>(`/api/tables/${made.body.id}/join`, { name: "Ann" });
    expect(joined.body.seat).toBe("N");
    const mike = new Player(made.body.id, made.body.token);
    const ann = new Player(made.body.id, joined.body.token);
    await mike.open();
    await ann.open();
    expect(mike.latest!.phase).toBe("lobby");
    expect(mike.latest!.seats.map((s) => s.name)).toEqual(["Ann", null, "Mike", null]);
    expect((await ann.act({ type: "start" })).body).toEqual({ ok: true });

    await waitFor(() => {
      for (const player of [mike, ann]) {
        const view = player.latest!;
        if (view.phase !== "result" && view.phase !== "done" && view.phase !== "lobby") {
          const shown = shownSeats(view);
          const own = view.play && (view.phase === "play" || view.phase === "resolve") ? view.play.hands[view.you!] : view.hands![view.you!];
          if (own.length > 0) expect(shown).toContain(view.you);
          const dummy = view.play?.dummyVisible ? view.play.dummy : null;
          for (const seat of shown) expect(seat === view.you || seat === dummy).toBe(true);
        }
        const action = due(view);
        if (action) void player.act(action);
      }
      return mike.latest!.phase === "result" || mike.latest!.phase === "done";
    }, 60_000);

    // At the end both see all four hands and the same score.
    await waitFor(() => ann.latest!.phase === mike.latest!.phase);
    expect(shownSeats(mike.latest!)).toEqual(SEATS);
    expect(ann.latest!.history).toEqual(mike.latest!.history);
    expect(mike.latest!.rubber!.seed).toBe(0);

    // A page that polls gets the same view.
    const polled = (await (await fetch(`${base}/api/tables/${made.body.id}/view?token=${made.body.token}`)).json()) as TableView;
    expect(polled.version).toBe(mike.latest!.version);
    await mike.close();
    await ann.close();
  }, 90_000);

  it("tells a page who sits where before it joins, and seats a friend where they pick", async () => {
    const made = await post<JoinReply>("/api/tables", { name: "Mike", seat: "S" });
    const peek = (await (await fetch(`${base}/api/tables/${made.body.id}/seats`)).json()) as SeatsPeek;
    expect(peek.phase).toBe("lobby");
    expect(peek.seats.map((s) => s.name)).toEqual([null, null, "Mike", null]);
    expect(JSON.stringify(peek)).not.toContain(made.body.token);
    const ann = await post<JoinReply>(`/api/tables/${made.body.id}/join`, { name: "Ann", seat: "N" });
    expect(ann.body.seat).toBe("N");
    expect((await fetch(`${base}/api/tables/nosuch/seats`)).status).toBe(404);
    // Once a deal is on, a newcomer's seat waits for the next deal.
    await post(`/api/tables/${made.body.id}/action`, { token: made.body.token, action: { type: "start" } });
    const bo = await post<JoinReply>(`/api/tables/${made.body.id}/join`, { name: "Bo", seat: "E" });
    expect(bo.body.seat).toBeNull();
    expect(bo.body.pending).toBe("E");
    const view = (await (await fetch(`${base}/api/tables/${made.body.id}/view?token=${bo.body.token}`)).json()) as TableView;
    expect(view.you).toBeNull();
    expect(view.pending).toBe("E");
  });

  it("keeps a stream alive with pings and takes a player back after a dropped connection", async () => {
    const made = await post<JoinReply>("/api/tables", { name: "Mike" });
    const first = new Player(made.body.id, made.body.token);
    await first.open();
    await waitFor(() => first.pings >= 2, 5_000);
    await first.close();
    await waitFor(() => app.tables.get(made.body.id)!.connectedCount() === 0, 5_000);
    const back = await post<JoinReply>(`/api/tables/${made.body.id}/join`, { name: "Mike", token: made.body.token });
    expect(back.body).toEqual({ id: made.body.id, token: made.body.token, seat: "S" });
    const again = new Player(made.body.id, made.body.token);
    await again.open();
    expect(again.latest!.you).toBe("S");
    expect(app.tables.get(made.body.id)!.connectedCount()).toBe(1);
    await again.close();
  });
});
