import { describe, expect, it } from "vitest";
import { turnOf } from "../src/engine/auction";
import { legalPlays } from "../src/engine/play";
import { totals } from "../src/engine/rubber";
import { SEATS, type Seat } from "../src/engine/types";
import { isHidden, practiceCanStart, type TableView } from "../src/online/protocol";
import { canPlayFrom, parseRecord, positionAt, stepCount, type DealRecord } from "../src/ui/archive";
import { parseAction, Table, type Clock, type Pacing } from "../server/table";

/** A clock that only moves when the test says so. */
class TestClock implements Clock {
  time = 1_000_000;
  private queue: { at: number; fn: () => void; order: number }[] = [];
  private order = 0;
  now(): number {
    return this.time;
  }
  later(fn: () => void, ms: number): void {
    this.queue.push({ at: this.time + ms, fn, order: this.order++ });
  }
  advance(ms: number): void {
    const end = this.time + ms;
    for (;;) {
      this.queue.sort((a, b) => a.at - b.at || a.order - b.order);
      const next = this.queue[0];
      if (!next || next.at > end) break;
      this.queue.shift();
      this.time = Math.max(this.time, next.at);
      next.fn();
    }
    this.time = end;
  }
}

const FAST: Pacing = { shuffleMs: 10, callMs: 10, cardMs: 10, trickMs: 10, graceMs: 30_000 };
/** Tests that play whole robot deals get time for a busy CI runner. */
const LONG = 60_000;

/** The hands a view shows face up. */
function shown(view: TableView): Seat[] {
  const hands = view.play && (view.phase === "play" || view.phase === "resolve") ? view.play.hands : view.hands;
  if (!hands) return [];
  return SEATS.filter((seat) => hands[seat].length > 0 && hands[seat].every((card) => !isHidden(card)));
}

/** People in seats pass and play their first legal card; robots do the rest. Runs until the deal is over. */
function playOut(table: Table, clock: TestClock, people: Partial<Record<Seat, string>>): void {
  for (let i = 0; i < 6000 && !practiceCanStart(table.phase); i++) {
    clock.advance(20);
    const view = table.viewFor(null);
    if (view.phase === "bid" && view.auction && !view.auction.finished) {
      const token = people[turnOf(view.auction)];
      if (token) table.act(token, { type: "call", call: { type: "pass" } });
    } else if (view.phase === "play" && view.play && !view.play.finished) {
      const decider = view.play.turn === view.play.dummy ? view.play.contract.declarer : view.play.turn;
      const token = people[decider];
      if (token) {
        const mine = table.viewFor(decider).play!;
        table.act(token, { type: "card", card: legalPlays(mine)[0]! });
      }
    }
  }
  expect(practiceCanStart(table.phase)).toBe(true);
}

/** A table with Mike at South, and Ann at North when asked, both with their pages open. */
function table(withAnn: boolean): { table: Table; clock: TestClock; mike: string; ann: string | null; people: Partial<Record<Seat, string>> } {
  const clock = new TestClock();
  const t = new Table("t", clock, FAST);
  const mike = t.join("Mike", "S").token;
  t.link(mike, true);
  const ann = withAnn ? t.join("Ann", "N").token : null;
  if (ann) t.link(ann, true);
  const people: Partial<Record<Seat, string>> = { S: mike, ...(ann ? { N: ann } : {}) };
  return { table: t, clock, mike, ann, people };
}

/** Play deals until one ends in a contract with some play, and return its record. */
function dealWithPlay(t: Table, clock: TestClock, people: Partial<Record<Seat, string>>, mike: string): DealRecord {
  t.act(mike, { type: "start" });
  for (let deal = 0; deal < 8; deal++) {
    playOut(t, clock, people);
    const record = t.dealsFor(mike)![0]!;
    if (record.cards.length > 0) return record;
    if (t.phase === "done") t.act(mike, { type: "new" });
    else t.act(mike, { type: "next" });
  }
  throw new Error("no deal with play");
}

describe("past deals at an online table", () => {
  it("keeps each finished deal with every call and card, and no seed", () => {
    const { table: t, clock, mike, people } = table(false);
    t.act(mike, { type: "start" });
    playOut(t, clock, people);
    const view = t.viewFor("S", mike);
    expect(view.deals).toBe(1);
    const [record] = t.dealsFor(mike)!;
    expect(record!.id).toBe("r1d1");
    expect(record!.rubber).toBe(1);
    expect(record!.seed).toBe(0);
    expect(record!.dealNumber).toBe(1);
    // It is a record the page can check and replay to the end.
    const checked = parseRecord(JSON.parse(JSON.stringify(record)));
    expect(checked).not.toBeNull();
    expect(positionAt(checked!, stepCount(checked!)).auction.finished).toBe(true);
    expect(t.dealsFor("nobody")).toBeNull();
  }, LONG);

  it("plays a past deal again at once for a player alone with robots, and never touches the rubber", () => {
    const { table: t, clock, mike, people } = table(false);
    const record = dealWithPlay(t, clock, people, mike);
    const before = t.viewFor("S", mike);
    const scoreBefore = totals(before.rubber!);
    const step = record.calls.length + 5;
    expect(canPlayFrom(record, step)).toBe(true);
    expect(t.act(mike, { type: "practice", deal: record.id, step })).toEqual({ ok: true });
    let view = t.viewFor("S", mike);
    expect(view.phase).toBe("shuffle");
    expect(view.practice).toMatchObject({ deal: record.id, step, original: record.result, rubber: 1 });
    expect(view.request).toBeNull();
    clock.advance(15);
    view = t.viewFor("S", mike);
    expect(view.phase).toBe("play");
    // Five cards of the original are on the table: one trick gathered, one card led to the next.
    expect(view.play!.tricks.length).toBe(1);
    expect(view.play!.currentTrick.length).toBe(1);
    // The robots' reasons are kept only up to the restart point.
    expect(view.whys!.cards.length).toBeLessThanOrEqual(5);
    // The rubber waits: no next deal, no new rubber, no ending it.
    expect(t.act(mike, { type: "next" }).ok).toBe(false);
    expect(t.act(mike, { type: "end" }).ok).toBe(false);
    // Past deals stay shut while the practice deal is played, since the original shows every hand.
    expect(t.dealsFor(mike)).toBeNull();
    playOut(t, clock, people);
    view = t.viewFor("S", mike);
    expect(view.phase).toBe("result");
    expect(view.score).not.toBeNull();
    expect(view.history).toEqual(before.history);
    expect(totals(view.rubber!)).toEqual(scoreBefore);
    expect(view.deals).toBe(before.deals);
    // Back to the rubber: the real deal's result is back as it was.
    expect(t.act(mike, { type: "practice-stop" })).toEqual({ ok: true });
    view = t.viewFor("S", mike);
    expect(view.practice).toBeNull();
    expect(view.phase).toBe(before.phase);
    expect(view.score).toEqual(before.score);
    expect(view.auction).toEqual(before.auction);
    expect(t.act(mike, { type: "next" }).ok || before.phase === "done").toBe(true);
  }, LONG);

  it("waits for the other player to agree, shows them the request, and drops it when they say not now", () => {
    const { table: t, clock, mike, ann, people } = table(true);
    const record = dealWithPlay(t, clock, people, mike);
    expect(t.act(mike, { type: "practice", deal: record.id, step: 0 })).toEqual({ ok: true });
    let annView = t.viewFor("N", ann!);
    expect(annView.practice).toBeNull();
    expect(annView.request).toMatchObject({ kind: "practice", by: "S", name: "Mike", deal: record.id, step: 0, waiting: ["N"] });
    // Ann cannot be outvoted by a second request while this one waits.
    expect(t.act(ann!, { type: "practice", deal: record.id, step: 1 }).ok).toBe(false);
    expect(t.act(ann!, { type: "practice-answer", accept: false })).toEqual({ ok: true });
    annView = t.viewFor("N", ann!);
    expect(annView.request).toBeNull();
    expect(annView.practice).toBeNull();
    // Asked again, Ann agrees and the whole table plays it.
    t.act(mike, { type: "practice", deal: record.id, step: 0 });
    expect(t.act(ann!, { type: "practice-answer", accept: true })).toEqual({ ok: true });
    clock.advance(15);
    const view = t.viewFor("N", ann!);
    expect(view.practice?.deal).toBe(record.id);
    expect(view.phase).toBe("bid");
    // Each player still sees only their own hand.
    expect(shown(view)).toEqual(["N"]);
    expect(shown(t.viewFor("S", mike))).toEqual(["S"]);
    expect(shown(t.viewFor(null))).toEqual([]);
  }, LONG);

  it("lets the asker take a request back", () => {
    const { table: t, clock, mike, ann, people } = table(true);
    const record = dealWithPlay(t, clock, people, mike);
    t.act(mike, { type: "practice", deal: record.id, step: 0 });
    expect(t.act(mike, { type: "practice-answer", accept: false })).toEqual({ ok: true });
    expect(t.viewFor("N", ann!).request).toBeNull();
  }, LONG);

  it("needs the other player's yes to stop a practice deal halfway, but not once it is over", () => {
    const { table: t, clock, mike, ann, people } = table(true);
    const record = dealWithPlay(t, clock, people, mike);
    const before = t.viewFor("S", mike);
    t.act(mike, { type: "practice", deal: record.id, step: 0 });
    t.act(ann!, { type: "practice-answer", accept: true });
    clock.advance(15);
    expect(t.act(mike, { type: "practice-stop" })).toEqual({ ok: true });
    expect(t.viewFor("N", ann!).request).toMatchObject({ kind: "stop", by: "S", waiting: ["N"] });
    expect(t.viewFor("S", mike).practice).not.toBeNull();
    t.act(ann!, { type: "practice-answer", accept: true });
    let view = t.viewFor("S", mike);
    expect(view.practice).toBeNull();
    expect(view.phase).toBe(before.phase);
    expect(view.score).toEqual(before.score);
    // Played to the end, either player goes back on their own.
    t.act(mike, { type: "practice", deal: record.id, step: 0 });
    t.act(ann!, { type: "practice-answer", accept: true });
    playOut(t, clock, people);
    expect(t.act(ann!, { type: "practice-stop" })).toEqual({ ok: true });
    view = t.viewFor("S", mike);
    expect(view.practice).toBeNull();
    expect(view.request).toBeNull();
  }, LONG);

  it("does not let a player whose page is closed hold up a request", () => {
    const { table: t, clock, mike, ann, people } = table(true);
    const record = dealWithPlay(t, clock, people, mike);
    t.act(mike, { type: "practice", deal: record.id, step: 0 });
    t.link(ann!, false);
    expect(t.viewFor("S", mike).practice).toBeNull();
    clock.advance(6_200);
    expect(t.viewFor("S", mike).practice?.deal).toBe(record.id);
  }, LONG);

  it("only starts between deals, only for a seated player, and only from a point the deal reached", () => {
    const { table: t, clock, mike, people } = table(false);
    const record = dealWithPlay(t, clock, people, mike);
    const watcher = t.join("Cy").token;
    expect(t.seatOf(watcher)).toBe("N");
    t.act(watcher, { type: "leave" });
    expect(t.seatOf(watcher)).toBeNull();
    expect(t.act(watcher, { type: "practice", deal: record.id, step: 0 }).ok).toBe(false);
    expect(t.act(mike, { type: "practice", deal: "nope", step: 0 }).ok).toBe(false);
    expect(t.act(mike, { type: "practice", deal: record.id, step: stepCount(record) }).ok).toBe(false);
    if (t.phase === "result") {
      t.act(mike, { type: "next" });
      clock.advance(5);
      expect(t.act(mike, { type: "practice", deal: record.id, step: 0 }).ok).toBe(false);
    }
  }, LONG);

  it("checks practice actions that come over the network", () => {
    expect(parseAction({ type: "practice", deal: "r1d2", step: 7 })).toEqual({ type: "practice", deal: "r1d2", step: 7 });
    expect(parseAction({ type: "practice", deal: "r1d2", step: -1 })).toBeNull();
    expect(parseAction({ type: "practice", deal: "r1d2", step: 1.5 })).toBeNull();
    expect(parseAction({ type: "practice", deal: 4, step: 1 })).toBeNull();
    expect(parseAction({ type: "practice-answer", accept: true })).toEqual({ type: "practice-answer", accept: true });
    expect(parseAction({ type: "practice-answer", accept: "yes" })).toBeNull();
    expect(parseAction({ type: "practice-stop" })).toEqual({ type: "practice-stop" });
  });
});

describe("playing a past deal again on the page", () => {
  const link = { server: "https://s.example", table: "abcd2345" };

  it("offers the whole table Play from here in the replay, and only between deals for a seated player", async () => {
    const { archiveOverlay } = await import("../src/ui/archiveView");
    const { freshModel } = await import("../src/ui/model");
    const { table: t, clock, mike, people } = table(false);
    const record = dealWithPlay(t, clock, people, mike);
    const model = freshModel();
    model.lang = "en";
    model.online = { link, token: mike, view: t.viewFor("S", mike), status: "live", name: "Mike", error: null, busy: false };
    model.archive = t.dealsFor(mike)!;
    let sheet = archiveOverlay(model, false, false);
    expect(sheet).toContain("last 20 deals");
    expect(sheet).toContain(`Rubber 1, deal ${record.dealNumber}`);
    expect(sheet).not.toContain("archive-delete");
    expect(sheet).not.toContain("archive-file");
    model.replay = { id: record.id, step: 3 };
    sheet = archiveOverlay(model, false, false);
    expect(sheet).toContain("Play from here with the table");
    expect(sheet).toContain("The other players at the table have to agree");
    expect(sheet).not.toMatch(/data-action="play-from-here" disabled/);
    model.online.view = { ...model.online.view!, phase: "play" };
    sheet = archiveOverlay(model, false, false);
    expect(sheet).toMatch(/data-action="play-from-here" disabled/);
    expect(sheet).toContain("once the deal on the table is finished");
    model.online.view = { ...model.online.view!, phase: "result", you: null };
    expect(archiveOverlay(model, false, false)).toContain("Only players in a seat can start this.");
  }, LONG);

  it("asks the other players to agree, words where play restarts, and shows the practice result against the original", async () => {
    const { requestOverlay, onlinePracticeResultOverlay, practiceFrom } = await import("../src/ui/onlineView");
    const { freshModel } = await import("../src/ui/model");
    expect(practiceFrom("en", 0, 6)).toBe("from the start");
    expect(practiceFrom("en", 3, 6)).toBe("from call 4");
    expect(practiceFrom("en", 6, 6)).toBe("from trick 1, card 1");
    expect(practiceFrom("en", 11, 6)).toBe("from trick 2, card 2");
    const { table: t, clock, mike, ann, people } = table(true);
    const record = dealWithPlay(t, clock, people, mike);
    t.act(mike, { type: "practice", deal: record.id, step: 0 });
    const model = freshModel();
    model.lang = "en";
    model.online = { link, token: ann, view: t.viewFor("N", ann!), status: "live", name: "Ann", error: null, busy: false };
    let sheet = requestOverlay(model);
    expect(sheet).toContain(`Mike asks the table to play deal ${record.dealNumber} of rubber 1 again, from the start. The rubber score stays as it is.`);
    expect(sheet).toContain('data-action="online-request-answer" data-accept="1"');
    expect(sheet).toContain("Waiting for Ann to agree.");
    model.online.view = t.viewFor("S", mike);
    sheet = requestOverlay(model);
    expect(sheet).toContain("Take back");
    expect(sheet).not.toContain('data-accept="1"');
    t.act(ann!, { type: "practice-answer", accept: true });
    playOut(t, clock, people);
    model.online.view = t.viewFor("N", ann!);
    model.phase = "result";
    model.sheetOpen = true;
    sheet = onlinePracticeResultOverlay(model, "this time");
    expect(sheet).toContain(`Original: ${record.result}`);
    expect(sheet).toContain('data-action="practice-again"');
    expect(sheet).toContain('data-action="online-practice-stop"');
  }, LONG);
});

describe("past deals over the network", () => {
  it("are read with the player's token, and refused to strangers", async () => {
    const { createApp } = await import("../server/app");
    const app = createApp({ pacing: FAST, heartbeatMs: 200 });
    await new Promise<void>((done) => app.server.listen(0, "127.0.0.1", () => done()));
    const address = app.server.address();
    const base = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
    try {
      const made = (await (await fetch(`${base}/api/tables`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "Mike" }) })).json()) as { id: string; token: string };
      const ok = await fetch(`${base}/api/tables/${made.id}/deals?token=${made.token}`);
      expect(ok.status).toBe(200);
      expect(await ok.json()).toEqual({ deals: [] });
      const refused = await fetch(`${base}/api/tables/${made.id}/deals?token=nobody`);
      expect(refused.status).toBe(403);
    } finally {
      app.stop();
      await new Promise<void>((done) => app.server.close(() => done()));
    }
  });
});
