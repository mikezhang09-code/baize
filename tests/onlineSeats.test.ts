import { describe, expect, it } from "vitest";
import { SEATS, type Seat } from "../src/engine/types";
import { isHidden, seatsCanMove, type TableView } from "../src/online/protocol";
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

/** The hands a view shows face up. */
function shown(view: TableView): Seat[] {
  const hands = view.play && (view.phase === "play" || view.phase === "resolve") ? view.play.hands : view.hands;
  if (!hands) return [];
  return SEATS.filter((seat) => hands[seat].length > 0 && hands[seat].every((card) => !isHidden(card)));
}

/** Robots play every seat, so a deal runs to its end by itself once nobody human is seated in turn. */
function runToResult(table: Table, clock: TestClock): void {
  for (let i = 0; i < 4000 && table.phase !== "result" && table.phase !== "done"; i++) clock.advance(50);
  expect(["result", "done"]).toContain(table.phase);
}

function startedTable(): { table: Table; clock: TestClock; mike: string } {
  const clock = new TestClock();
  const table = new Table("t", clock, FAST);
  const mike = table.join("Mike", "S").token;
  table.link(mike, true);
  return { table, clock, mike };
}

describe("choosing seats at an online table", () => {
  it("lets a friend pick North to partner a player who took South", () => {
    const clock = new TestClock();
    const table = new Table("t", clock, FAST);
    expect(table.join("Mike", "S").seat).toBe("S");
    expect(table.join("Ann", "N").seat).toBe("N");
    expect(table.join("Bo", "E").seat).toBe("E");
    expect(table.seatInfo().map((info) => info.name)).toEqual(["Ann", "Bo", "Mike", null]);
  });

  it("only moves seats between deals", () => {
    expect(["lobby", "result", "done"].every((phase) => seatsCanMove(phase as never))).toBe(true);
    expect(["shuffle", "bid", "play", "resolve"].some((phase) => seatsCanMove(phase as never))).toBe(false);
  });

  it("seats someone who joins during a deal when the next deal starts, and shows them no hand before", () => {
    const { table, clock, mike } = startedTable();
    table.act(mike, { type: "start" });
    clock.advance(30);
    expect(table.phase).not.toBe("lobby");
    const ann = table.join("Ann", "N");
    expect(ann.seat).toBeNull();
    expect(ann.pending).toBe("N");
    expect(table.seatOf(ann.token)).toBeNull();
    const view = table.viewFor(null, ann.token);
    expect(view.pending).toBe("N");
    expect(shown(view)).toEqual([]);
    expect(view.seats.find((info) => info.seat === "N")!.next).toBe("Ann");
    // A second newcomer cannot take the seat Ann picked.
    const bo = table.join("Bo", "N");
    expect(bo.pending).toBe("E");
    // Mike steps away so the robots finish the deal.
    table.act(mike, { type: "leave" });
    runToResult(table, clock);
    expect(table.seatOf(ann.token)).toBe("N");
    expect(table.seatOf(bo.token)).toBe("E");
    expect(table.viewFor("N", ann.token).pending).toBeNull();
  }, 30_000); // plays robot deals, which can pass 5 s on a busy CI runner

  it("saves a seat picked during a deal, lets the player change their mind, and moves them when the deal ends", () => {
    const { table, clock, mike } = startedTable();
    const ann = table.join("Ann", "N").token;
    table.act(mike, { type: "start" });
    clock.advance(30);
    // Moving during the deal would show Ann a second hand, so it waits.
    expect(table.act(ann, { type: "sit", seat: "E" })).toEqual({ ok: true });
    expect(table.seatOf(ann)).toBe("N");
    expect(table.viewFor("N", ann).pending).toBe("E");
    expect(shown(table.viewFor("N", ann))).toEqual(["N"]);
    // Mike cannot pick the seat Ann has saved.
    expect(table.act(mike, { type: "sit", seat: "E" }).ok).toBe(false);
    // Picking her own seat again forgets the move; picking West saves that instead.
    expect(table.act(ann, { type: "sit", seat: "N" })).toEqual({ ok: true });
    expect(table.viewFor("N", ann).pending).toBeNull();
    expect(table.act(ann, { type: "sit", seat: "W" })).toEqual({ ok: true });
    // A seat with a player is never free to sit in.
    expect(table.act(ann, { type: "sit", seat: "S" }).ok).toBe(false);
    table.link(mike, false);
    table.link(ann, false);
    clock.advance(31_000);
    runToResult(table, clock);
    expect(table.seatOf(ann)).toBe("W");
    expect(table.seatInfo().find((info) => info.seat === "N")!.name).toBeNull();
    // Between deals a move is at once.
    expect(table.act(ann, { type: "sit", seat: "N" })).toEqual({ ok: true });
    expect(table.seatOf(ann)).toBe("N");
  }, 30_000); // plays a whole robot deal, which can pass 5 s on a busy CI runner

  it("changes seats with another player when they accept, and only between deals", () => {
    const clock = new TestClock();
    const table = new Table("t", clock, FAST);
    const mike = table.join("Mike", "S").token;
    const ann = table.join("Ann", "E").token;
    const bo = table.join("Bo", "W").token;
    // Asking for a robot's seat, or your own, is not a swap.
    expect(table.act(mike, { type: "swap", seat: "N" }).ok).toBe(false);
    expect(table.act(mike, { type: "swap", seat: "S" }).ok).toBe(false);
    expect(table.act(mike, { type: "swap", seat: "E" })).toEqual({ ok: true });
    expect(table.viewFor("E", ann).offers).toEqual([{ from: "S", to: "E" }]);
    // Only Ann can accept; Bo has nothing to answer.
    expect(table.act(mike, { type: "swap-answer", seat: "E", accept: true }).ok).toBe(false);
    expect(table.act(bo, { type: "swap-answer", seat: "S", accept: true }).ok).toBe(false);
    expect(table.act(ann, { type: "swap-answer", seat: "S", accept: true })).toEqual({ ok: true });
    expect(table.seatOf(mike)).toBe("E");
    expect(table.seatOf(ann)).toBe("S");
    expect(table.viewFor("S", ann).offers).toEqual([]);
    // Turned down, and taken back.
    table.act(bo, { type: "swap", seat: "S" });
    expect(table.act(ann, { type: "swap-answer", seat: "W", accept: false })).toEqual({ ok: true });
    expect(table.seatOf(bo)).toBe("W");
    table.act(bo, { type: "swap", seat: "E" });
    expect(table.act(bo, { type: "swap-answer", seat: "E", accept: false })).toEqual({ ok: true });
    expect(table.viewFor("W", bo).offers).toEqual([]);
    // An open request is dropped when the deal starts, and none can be made during it.
    table.act(bo, { type: "swap", seat: "E" });
    table.act(mike, { type: "start" });
    expect(table.viewFor("W", bo).offers).toEqual([]);
    clock.advance(30);
    expect(table.act(bo, { type: "swap", seat: "E" }).ok).toBe(false);
    expect(table.act(mike, { type: "swap-answer", seat: "W", accept: true }).ok).toBe(false);
  });

  it("lets a watcher take a seat a player gives back to a robot", () => {
    const clock = new TestClock();
    const table = new Table("t", clock, FAST);
    const tokens = ["A", "B", "C", "D"].map((name) => table.join(name).token);
    const eve = table.join("Eve");
    expect(eve.seat).toBeNull();
    expect(eve.pending).toBeUndefined();
    table.act(tokens[1]!, { type: "leave" });
    expect(table.act(eve.token, { type: "sit", seat: "N" })).toEqual({ ok: true });
    expect(table.seatOf(eve.token)).toBe("N");
  });

  it("checks seat actions that come over the network", () => {
    expect(parseAction({ type: "swap", seat: "E" })).toEqual({ type: "swap", seat: "E" });
    expect(parseAction({ type: "swap", seat: "X" })).toBeNull();
    expect(parseAction({ type: "swap-answer", seat: "N", accept: true })).toEqual({ type: "swap-answer", seat: "N", accept: true });
    expect(parseAction({ type: "swap-answer", seat: "N", accept: "yes" })).toBeNull();
  });
});

describe("the seat picker on the page", () => {
  const link = { server: "https://s.example", table: "abcd2345" };

  it("offers only the free seats before joining and names the one picked", async () => {
    const { lobbyPage } = await import("../src/ui/onlineView");
    const { freshModel } = await import("../src/ui/model");
    const model = freshModel();
    model.lang = "en";
    model.online = {
      link,
      token: null,
      view: null,
      status: "connecting",
      name: "Ann",
      error: null,
      busy: false,
      pick: "N",
      peek: {
        id: "abcd2345",
        phase: "lobby",
        seats: [
          { seat: "N", name: null, away: false, covered: false, next: null },
          { seat: "E", name: null, away: false, covered: false, next: null },
          { seat: "S", name: "Mike", away: false, covered: false, next: null },
          { seat: "W", name: null, away: false, covered: false, next: null },
        ],
      },
    };
    const page = lobbyPage(model);
    expect(page).toContain("Sit North");
    expect(page).toContain("Mike");
    expect(page.match(/data-action="online-pick"/g)!.length).toBe(3);
    expect(page).not.toContain('data-action="online-pick" data-seat="S"');
    model.online.peek!.phase = "play";
    expect(lobbyPage(model)).toContain("sit down when the next deal starts");
    for (const info of model.online.peek!.seats) info.name = info.name ?? "Someone";
    expect(lobbyPage(model)).toContain("Join and watch");
  });

  it("shows partner, swap requests and a saved seat in the seats sheet", async () => {
    const { seatsOverlay, onlineHeaderNote } = await import("../src/ui/onlineView");
    const { freshModel } = await import("../src/ui/model");
    const model = freshModel();
    model.lang = "en";
    const table = new Table("abcd2345", new TestClock(), FAST);
    const mike = table.join("Mike", "S").token;
    const ann = table.join("Ann", "N").token;
    table.join("Bo", "E");
    table.act(ann, { type: "swap", seat: "S" });
    model.online = { link, token: mike, view: { ...table.viewFor("S", mike), phase: "result" }, status: "live", name: "Mike", error: null, busy: false, seatsOpen: true };
    let sheet = seatsOverlay(model);
    expect(sheet).toContain("your partner");
    expect(sheet).toContain("Ann asks to change seats with you. You would sit North.");
    expect(sheet).toContain('data-action="online-swap-answer" data-seat="N" data-accept="1"');
    expect(sheet).toContain('data-action="online-swap" data-seat="E"');
    expect(sheet).toContain('data-action="online-sit" data-seat="W"');
    // During a deal: a robot seat can be saved for the next deal, and no swaps are offered.
    model.online.view = { ...table.viewFor("S", mike), phase: "play", offers: [], pending: "W", notice: null };
    sheet = seatsOverlay(model);
    expect(sheet).toContain("Seats change between deals");
    expect(sheet).toContain("You sit West when this deal ends.");
    expect(sheet).toContain("Picked");
    expect(sheet).toContain("Stay here");
    expect(sheet).not.toContain("online-swap\"");
    expect(onlineHeaderNote(model)).toBe("You sit West when this deal ends.");
  });
});
