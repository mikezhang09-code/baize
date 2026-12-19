/**
 * Check a running table server end to end from outside, the way two friends' pages
 * would use it: make a table, join it, open both event streams, deal, and play a
 * whole deal with two robots, checking that each page sees only its own cards.
 *
 *   npx vite-node server/smoke.ts -- https://8080-xxxx.instabox.sh
 */
import { isLegalCall, legalCalls, turnOf } from "../src/engine/auction";
import { legalPlays } from "../src/engine/play";
import { SEATS, type Seat } from "../src/engine/types";
import { isHidden, type JoinReply, type TableAction, type TableView } from "../src/online/protocol";

const base = (process.argv.slice(2).find((arg) => arg.startsWith("http")) ?? "").replace(/\/+$/, "");
if (!base) {
  console.error("usage: smoke.ts <server url>");
  process.exit(2);
}

function fail(message: string): never {
  console.error(`SMOKE FAILED: ${message}`);
  process.exit(1);
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(`${base}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = (await response.json()) as T;
  if (!response.ok) fail(`${path} answered ${response.status}: ${JSON.stringify(data)}`);
  return data;
}

class Page {
  latest: TableView | null = null;
  views = 0;
  pings = 0;
  firstViewMs = -1;
  private abort = new AbortController();
  constructor(
    readonly name: string,
    readonly table: string,
    readonly token: string,
  ) {}

  async open(): Promise<void> {
    const started = Date.now();
    const response = await fetch(`${base}/api/tables/${this.table}/events?token=${this.token}`, { signal: this.abort.signal });
    if (!response.ok || !response.body) fail(`${this.name}'s event stream answered ${response.status}`);
    const type = response.headers.get("content-type") ?? "";
    if (!type.includes("text/event-stream")) fail(`event stream came back as ${type}`);
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    void (async () => {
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
              if (this.firstViewMs < 0) this.firstViewMs = Date.now() - started;
              this.latest = JSON.parse(data) as TableView;
              this.views += 1;
            }
            if (event === "ping") this.pings += 1;
          }
        }
      } catch {
        /* closed */
      }
    })();
    await until(() => this.latest !== null, 15_000, `${this.name}'s first view never arrived through the stream`);
  }

  close(): void {
    this.abort.abort();
  }

  act(action: TableAction): Promise<{ ok: boolean; error?: string }> {
    return post(`/api/tables/${this.table}/action`, { token: this.token, action });
  }
}

async function until(test: () => boolean, ms: number, message: string): Promise<void> {
  const end = Date.now() + ms;
  while (!test()) {
    if (Date.now() > end) fail(message);
    await new Promise((done) => setTimeout(done, 25));
  }
}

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

function leaks(view: TableView): Seat[] {
  if (view.phase === "result" || view.phase === "done" || view.phase === "lobby") return [];
  const hands = view.play && (view.phase === "play" || view.phase === "resolve") ? view.play.hands : view.hands!;
  const dummy = view.play?.dummyVisible ? view.play.dummy : null;
  return SEATS.filter((seat) => seat !== view.you && seat !== dummy && hands[seat].some((card) => !isHidden(card)));
}

async function main(): Promise<void> {
  const health = await fetch(`${base}/api/health`);
  if (!health.ok) fail(`health check answered ${health.status}`);
  console.log(`health: ${JSON.stringify(await health.json())}`);

  const page = await fetch(`${base}/`);
  const html = await page.text();
  console.log(`page: ${page.status}, ${html.includes("Baize") ? "the game page" : "not the game page"}`);

  const made = await post<JoinReply>("/api/tables", { name: "Smoke A" });
  const joined = await post<JoinReply>(`/api/tables/${made.id}/join`, { name: "Smoke B" });
  console.log(`table ${made.id}: A sits ${made.seat}, B sits ${joined.seat}`);
  const a = new Page("A", made.id, made.token);
  const b = new Page("B", made.id, joined.token);
  await a.open();
  await b.open();
  console.log(`first view through the stream after ${a.firstViewMs} ms and ${b.firstViewMs} ms`);
  const started = Date.now();
  const result = await a.act({ type: "start" });
  if (!result.ok) fail(`start refused: ${result.error}`);

  let moves = 0;
  const end = Date.now() + 240_000;
  while (Date.now() < end) {
    for (const p of [a, b]) {
      const view = p.latest!;
      const leaked = leaks(view);
      if (leaked.length) fail(`${p.name} (${view.you}) was sent the cards of ${leaked.join(", ")}`);
      const action = due(view);
      if (action) {
        const version = view.version;
        const reply = await p.act(action);
        if (reply.ok) {
          moves += 1;
          await until(() => p.latest!.version > version, 10_000, `${p.name} heard nothing back after acting`);
        }
      }
    }
    if (a.latest!.phase === "result" || a.latest!.phase === "done") break;
    await new Promise((done) => setTimeout(done, 50));
  }
  const final = a.latest!;
  if (final.phase !== "result" && final.phase !== "done") fail(`deal did not finish, phase ${final.phase}`);
  await until(() => b.latest!.version >= final.version, 10_000, "B never saw the result");
  const allShown = SEATS.every((seat) => final.hands![seat].every((card) => !isHidden(card)));
  console.log(`deal finished in ${Math.round((Date.now() - started) / 1000)} s: ${final.history.at(-1)?.text}; ${moves} human moves`);
  console.log(`stream events: A ${a.views} views, B ${b.views} views; all hands shown at the end: ${allShown}`);
  if (!allShown) fail("the hands were not shown at the end");
  // A stream that goes quiet must still be kept open by the server's pings.
  await new Promise((done) => setTimeout(done, 17_000));
  console.log(`pings after a quiet 17 s: A ${a.pings}, B ${b.pings}`);
  if (a.pings < 1) fail("no keep-alive ping came through the stream");
  a.close();
  b.close();
  console.log(`SMOKE PASSED: ${base}/?table=${made.id}`);
  process.exit(0);
}

void main().catch((error: unknown) => fail(error instanceof Error ? error.stack ?? error.message : String(error)));
