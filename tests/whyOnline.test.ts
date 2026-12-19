import { describe, expect, it } from "vitest";
import { isLegalCall, legalCalls, turnOf } from "../src/engine/auction";
import { legalPlays } from "../src/engine/play";
import { SEATS } from "../src/engine/types";
import type { TableView } from "../src/online/protocol";
import { Table, type Clock, type Pacing } from "../server/table";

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

function cardsPlayed(view: TableView): number {
  if (!view.play) return 0;
  return view.play.tricks.length * 4 + view.play.currentTrick.length;
}

describe("robot reasons at an online table", () => {
  it("arrive with each robot call and card, never before, and never for a person", () => {
    const clock = new TestClock();
    const table = new Table("t", clock, FAST);
    const mike = table.join("Mike").token;
    table.link(mike, true);
    expect(table.act(mike, { type: "start" })).toEqual({ ok: true });
    let robotCalls = 0;
    let robotCards = 0;
    for (let i = 0; i < 3000 && table.phase !== "result" && table.phase !== "done"; i++) {
      for (const seat of SEATS) {
        const view = table.viewFor(seat);
        const whys = view.whys!;
        expect(whys.calls.length).toBeLessThanOrEqual(view.auction?.calls.length ?? 0);
        expect(whys.cards.length).toBeLessThanOrEqual(cardsPlayed(view));
        expect(JSON.stringify(whys)).not.toContain("rank");
        view.auction?.calls.forEach((entry, index) => {
          if (entry.seat === "S") expect(whys.calls[index] ?? null).toBeNull();
          else expect(whys.calls[index]).toBeTruthy();
        });
      }
      const view = table.viewFor("S");
      robotCalls = view.whys!.calls.filter(Boolean).length;
      robotCards = view.whys!.cards.filter(Boolean).length;
      if (view.phase === "bid" && view.auction && !view.auction.finished && turnOf(view.auction) === "S") {
        const pass = { type: "pass" } as const;
        table.act(mike, { type: "call", call: isLegalCall(view.auction, pass) ? pass : legalCalls(view.auction)[0]! });
        continue;
      }
      if (view.phase === "play" && view.play && !view.play.finished) {
        const turn = view.play.turn;
        const decider = turn === view.play.dummy ? view.play.contract.declarer : turn;
        if (decider === "S") {
          table.act(mike, { type: "card", card: legalPlays(view.play, turn)[0]! });
          continue;
        }
      }
      clock.advance(50);
    }
    expect(robotCalls).toBeGreaterThan(0);
    const end = table.viewFor("S");
    if (end.play) expect(robotCards).toBeGreaterThan(0);
  });
});
