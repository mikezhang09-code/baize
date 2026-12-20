import { describe, expect, it } from "vitest";
import { isLegalCall, legalCalls, turnOf } from "../src/engine/auction";
import { legalPlays } from "../src/engine/play";
import { SEATS, type Card, type Seat } from "../src/engine/types";
import { isHidden, type TableView } from "../src/online/protocol";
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
  /** Run everything due within ms, in time order. */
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
  pending(): number {
    return this.queue.length;
  }
}

const FAST: Pacing = { shuffleMs: 10, callMs: 10, cardMs: 10, trickMs: 10, graceMs: 30_000 };

function seatedTable(clock: TestClock): { table: Table; mike: string; ann: string } {
  const table = new Table("t1", clock, FAST);
  const mike = table.join("Mike").token;
  const ann = table.join("Ann").token;
  // Both have the page open.
  table.link(mike, true);
  table.link(ann, true);
  return { table, mike, ann };
}

/** Make the human decision that is due, from the player's own view, or return false. */
function humanMove(table: Table, tokens: Record<string, string>): boolean {
  for (const token of Object.values(tokens)) {
    const seat = table.seatOf(token);
    if (!seat) continue;
    const view = table.viewFor(seat);
    if (view.phase === "bid" && view.auction && !view.auction.finished && turnOf(view.auction) === seat) {
      const pass = { type: "pass" } as const;
      const call = isLegalCall(view.auction, pass) ? pass : legalCalls(view.auction)[0]!;
      expect(table.act(token, { type: "call", call })).toEqual({ ok: true });
      return true;
    }
    if (view.phase === "play" && view.play && !view.play.finished) {
      const turn = view.play.turn;
      const decider = turn === view.play.dummy ? view.play.contract.declarer : turn;
      if (decider !== seat) continue;
      const card = legalPlays(view.play, turn)[0]!;
      expect(isHidden(card)).toBe(false);
      expect(table.act(token, { type: "card", card })).toEqual({ ok: true });
      return true;
    }
  }
  return false;
}

function playToEnd(table: Table, clock: TestClock, tokens: Record<string, string>, check?: (views: TableView[]) => void): void {
  for (let i = 0; i < 2000; i++) {
    if (table.phase === "result" || table.phase === "done") return;
    check?.(SEATS.map((seat) => table.viewFor(seat)));
    if (!humanMove(table, tokens)) clock.advance(50);
  }
  throw new Error(`deal did not finish, phase ${table.phase}`);
}

function openSeats(view: TableView): Seat[] {
  return SEATS.filter((seat) => view.hands![seat].some((card) => !isHidden(card)));
}

describe("online table", () => {
  it("seats players South, North, then the seat asked for, and the fifth watches", () => {
    const table = new Table("t", new TestClock(), FAST);
    expect(table.join("Mike").seat).toBe("S");
    expect(table.join("Ann").seat).toBe("N");
    expect(table.join("Bo", "W").seat).toBe("W");
    expect(table.join("Cy", "W").seat).toBe("E");
    const watcher = table.join("Di");
    expect(watcher.seat).toBeNull();
    expect(table.viewFor(null).seats.map((s) => s.name)).toEqual(["Ann", "Cy", "Mike", "Bo"]);
    expect(table.act(watcher.token, { type: "start" }).ok).toBe(false);
  });

  it("gives a returning player the same seat for their token", () => {
    const table = new Table("t", new TestClock(), FAST);
    const first = table.join("Mike");
    table.join("Ann");
    expect(table.join("Mike again", undefined, first.token)).toEqual({ token: first.token, seat: "S" });
    expect(table.viewFor("S").seats.find((s) => s.seat === "S")!.name).toBe("Mike again");
  });

  it("cleans nicknames", () => {
    const table = new Table("t", new TestClock(), FAST);
    table.join("  <b>Mike</b>\u0007 with a very long name indeed  ");
    expect(table.viewFor("S").seats[2]!.name).toBe("bMike/b with a very");
    table.join("   ");
    expect(table.viewFor("S").seats[0]!.name).toBe("Guest");
  });

  it("shows each seat only its own hand, then dummy, then everything after the deal", () => {
    const clock = new TestClock();
    const { table, mike, ann } = seatedTable(clock);
    expect(table.act(mike, { type: "start" })).toEqual({ ok: true });
    let sawDummy = false;
    playToEnd(table, clock, { mike, ann }, (views) => {
      for (const view of views) {
        expect(view.rubber!.seed).toBe(0);
        if (view.phase === "shuffle" || view.phase === "bid") expect(openSeats(view)).toEqual([view.you]);
        if ((view.phase === "play" || view.phase === "resolve") && view.play) {
          const shown = SEATS.filter((seat) => view.play!.hands[seat].some((card) => !isHidden(card)));
          const allowed = new Set<Seat>([view.you!]);
          if (view.play.dummyVisible) allowed.add(view.play.dummy);
          for (const seat of shown) expect(allowed.has(seat)).toBe(true);
          if (view.play.dummyVisible && view.you !== view.play.dummy && view.play.hands[view.play.dummy].length > 0) {
            expect(shown).toContain(view.play.dummy);
            sawDummy = true;
          }
          // A hidden hand still has the right number of cards.
          for (const seat of SEATS) expect(view.play.hands[seat].length).toBe(13 - view.play.tricks.length - (view.play.currentTrick.some((t) => t.seat === seat) ? 1 : 0));
        }
      }
      const watcher = table.viewFor(null);
      if (watcher.phase !== "result" && watcher.phase !== "done") {
        expect(watcher.hands!.S.every(isHidden)).toBe(true);
      }
    });
    const passedOut = table.viewFor("S").score?.contract === null;
    if (!passedOut) expect(sawDummy).toBe(true);
    for (const seat of SEATS) {
      const view = table.viewFor(seat);
      expect(view.phase === "result" || view.phase === "done").toBe(true);
      expect(openSeats(view)).toEqual(SEATS);
      expect(view.history).toHaveLength(1);
    }
  }, 120_000);

  it("plays a whole rubber with two players and two robots", () => {
    const clock = new TestClock();
    const { table, mike, ann } = seatedTable(clock);
    table.act(mike, { type: "start" });
    for (let deal = 0; deal < 40 && table.phase !== "done"; deal++) {
      playToEnd(table, clock, { mike, ann });
      if (table.phase === "result") expect(table.act(ann, { type: "next" })).toEqual({ ok: true });
    }
    expect(table.phase).toBe("done");
    const view = table.viewFor("S");
    expect(view.rubber!.rubberOver).toBe(true);
    expect(view.history.length).toBeGreaterThanOrEqual(2);
    expect(table.act(mike, { type: "new" })).toEqual({ ok: true });
    expect(table.viewFor("S").history).toHaveLength(0);
  }, 120_000);

  it("refuses calls and cards out of turn, illegal ones, and unknown players", () => {
    const clock = new TestClock();
    const { table, mike, ann } = seatedTable(clock);
    table.act(mike, { type: "start" });
    clock.advance(20);
    // Let robots bid until a human is due.
    for (let i = 0; i < 10 && !table.viewFor("S").auction!.calls.length; i++) clock.advance(20);
    const view = table.viewFor("S");
    const due = turnOf(view.auction!);
    const other = due === "S" ? ann : mike;
    if (due === "S" || due === "N") {
      expect(table.act(other, { type: "call", call: { type: "pass" } })).toEqual({ ok: false, error: "not your turn" });
      const own = due === "S" ? mike : ann;
      expect(table.act(own, { type: "call", call: { type: "redouble" } }).ok).toBe(false);
    }
    expect(table.act("nobody", { type: "start" })).toEqual({ ok: false, error: "unknown player" });
    expect(table.act(mike, { type: "card", card: { suit: "S", rank: 14 } })).toEqual({ ok: false, error: "not playing now" });
    expect(table.act(mike, { type: "start" }).ok).toBe(false);
  });

  it("lets a robot play for a player who has been away past the grace period, until they return", () => {
    const clock = new TestClock();
    const { table, mike, ann } = seatedTable(clock);
    table.act(mike, { type: "start" });
    table.link(ann, false);
    // Mike is here; Ann (North) is not. Mike's own turns still wait for him.
    for (let i = 0; i < 200 && table.phase !== "result" && table.phase !== "done"; i++) {
      if (!humanMove(table, { mike })) clock.advance(1_000);
    }
    expect(["result", "done"]).toContain(table.phase);
    expect(table.viewFor("S").seats.find((s) => s.seat === "N")!.covered).toBe(true);
    table.link(ann, true);
    expect(table.viewFor("S").seats.find((s) => s.seat === "N")).toMatchObject({ name: "Ann", away: false, covered: false });
  }, 120_000);

  it("waits for a player whose turn it is while they are connected", () => {
    const clock = new TestClock();
    const table = new Table("t", clock, FAST);
    const mike = table.join("Mike").token;
    table.link(mike, true);
    table.act(mike, { type: "start" });
    for (let i = 0; i < 100; i++) {
      const view = table.viewFor("S");
      if (view.phase === "bid" && turnOf(view.auction!) === "S") break;
      clock.advance(20);
    }
    const before = table.viewFor("S").version;
    clock.advance(10 * 60_000);
    expect(table.viewFor("S").version).toBe(before);
    expect(turnOf(table.viewFor("S").auction!)).toBe("S");
  });

  it("gives a seat to a robot when its player leaves, and lets someone sit in an empty seat", () => {
    const clock = new TestClock();
    const { table, ann } = seatedTable(clock);
    expect(table.act(ann, { type: "sit", seat: "S" }).ok).toBe(false);
    expect(table.act(ann, { type: "sit", seat: "E" })).toEqual({ ok: true });
    expect(table.seatOf(ann)).toBe("E");
    expect(table.act(ann, { type: "leave" })).toEqual({ ok: true });
    expect(table.seatOf(ann)).toBeNull();
    expect(table.viewFor(null).seats.find((s) => s.seat === "E")!.name).toBeNull();
    expect(table.act(ann, { type: "sit", seat: "W" })).toEqual({ ok: true });
    expect(table.seatOf(ann)).toBe("W");
  });

  it("can end a rubber early", () => {
    const clock = new TestClock();
    const { table, mike } = seatedTable(clock);
    table.act(mike, { type: "start" });
    clock.advance(100);
    expect(table.act(mike, { type: "end" })).toEqual({ ok: true });
    expect(table.phase).toBe("done");
    expect(table.viewFor("S").rubber!.abandoned).toBe(true);
  });

  it("checks actions that come over the network", () => {
    expect(parseAction({ type: "call", call: { type: "bid", level: 3, strain: "NT" } })).toEqual({ type: "call", call: { type: "bid", level: 3, strain: "NT" } });
    expect(parseAction({ type: "call", call: { type: "bid", level: 8, strain: "NT" } })).toBeNull();
    expect(parseAction({ type: "card", card: { suit: "H", rank: 12, extra: 1 } })).toEqual({ type: "card", card: { suit: "H", rank: 12 } });
    expect(parseAction({ type: "card", card: { suit: "C", rank: 0 } as Card })).toBeNull();
    expect(parseAction({ type: "sit", seat: "Q" })).toBeNull();
    expect(parseAction({ type: "steal" })).toBeNull();
    expect(parseAction("start")).toBeNull();
  });
});

describe("people at the table, for the deploy check", () => {
  it("counts open pages and recent drop-offs, and forgets a table everyone left", () => {
    const clock = new TestClock();
    const { table, mike, ann } = seatedTable(clock);
    expect(table.presentCount()).toBe(2);
    table.link(ann, false);
    // Ann just dropped off: she may be back in a moment, so she still counts.
    clock.advance(60_000);
    expect(table.presentCount()).toBe(2);
    clock.advance(61_000);
    expect(table.presentCount()).toBe(1);
    table.link(mike, false);
    clock.advance(121_000);
    expect(table.presentCount()).toBe(0);
  });
});
