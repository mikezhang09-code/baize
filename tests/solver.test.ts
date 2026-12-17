import { describe, expect, it } from "vitest";
import { Solver } from "../src/engine/ai/solver";
import { cardKey, createDeck, dealHands, mulberry32, shuffle, sideOf } from "../src/engine/cards";
import { applyPlay, legalPlays, startPlay } from "../src/engine/play";
import type { Contract, PlayState, Seat, Strain } from "../src/engine/types";

function nsTricks(state: PlayState): number {
  return (["N", "S"] as Seat[]).reduce((sum, seat) => sum + state.tricksWon[seat], 0);
}

/** Plain minimax over every legal card, no pruning: the reference answer. */
function bruteForce(state: PlayState): number {
  if (state.finished) return nsTricks(state);
  const ns = sideOf(state.turn) === "NS";
  let best = ns ? -1 : 99;
  for (const card of legalPlays(state)) {
    const value = bruteForce(applyPlay(state, card));
    best = ns ? Math.max(best, value) : Math.min(best, value);
  }
  return best;
}

function solverFor(state: PlayState): Solver {
  return new Solver({ hands: state.hands, trump: state.trump, turn: state.turn, currentTrick: state.currentTrick });
}

/** A random deal played at random down to a few tricks, sometimes stopping mid-trick. */
function endgame(seed: number, tricksLeft: number, strain: Strain): PlayState {
  const rng = mulberry32(seed);
  const contract: Contract = { level: 3, strain, declarer: "S", multiplier: 1 };
  let state = startPlay(contract, dealHands(shuffle(createDeck(), seed), "N"));
  const stopAt = (13 - tricksLeft) * 4 + Math.floor(rng() * 4);
  for (let played = 0; played < stopAt; played++) {
    const legal = legalPlays(state);
    state = applyPlay(state, legal[Math.floor(rng() * legal.length)]!);
  }
  return state;
}

describe("double-dummy solver", () => {
  it("agrees with plain minimax on random three-trick endings", () => {
    for (let seed = 1; seed <= 120; seed++) {
      const strain = (["NT", "S", "H", "D", "C"] as Strain[])[seed % 5]!;
      const state = endgame(seed, 3, strain);
      const already = nsTricks(state);
      expect(solverFor(state).solve()! + already).toBe(bruteForce(state));
    }
  });

  it("values every legal card the same way plain minimax does", () => {
    for (let seed = 200; seed <= 260; seed++) {
      const state = endgame(seed, 3, seed % 2 ? "NT" : "H");
      const each = solverFor(state).solveEach()!;
      const already = nsTricks(state);
      for (const card of legalPlays(state)) {
        expect(each.get(cardKey(card))! + already).toBe(bruteForce(applyPlay(state, card)));
      }
    }
  });

  it("agrees with plain minimax on four-trick endings, in every strain", () => {
    for (let seed = 300; seed <= 335; seed++) {
      const state = endgame(seed, 4, (["NT", "S", "H", "D", "C"] as Strain[])[seed % 5]!);
      expect(solverFor(state).solve()! + nsTricks(state)).toBe(bruteForce(state));
    }
  }, 30_000);

  it("gives up cleanly when the node budget runs out", () => {
    const state = endgame(7, 13, "NT");
    expect(solverFor(state).solve(50)).toBeNull();
  });

  it("gives up when the clock passes its deadline, and solves with time to spare", () => {
    const state = endgame(7, 8, "NT");
    const counter = solverFor(state);
    counter.solveEach();
    expect(counter.searched).toBeGreaterThan(1024);
    expect(solverFor(state).solveEach(2_000_000, performance.now() - 1)).toBeNull();
    expect(solverFor(state).solveEach(2_000_000, performance.now() + 60_000)).not.toBeNull();
  });
});
