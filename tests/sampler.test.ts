import { describe, expect, it } from "vitest";
import { boardConditions, boardHands } from "../bench/match";
import { chooseCall } from "../src/engine/ai/bid";
import { chooseCard, leadHint } from "../src/engine/ai/playCard";
import { chooseCardBySampling } from "../src/engine/ai/sampler";
import { applyCall, contractOf, createAuction, turnOf } from "../src/engine/auction";
import { cardKey } from "../src/engine/cards";
import { applyPlay, legalPlays, playerView, startPlay } from "../src/engine/play";
import type { PlayState } from "../src/engine/types";

/** A benchmark board bid and played by today's robots until the given trick. */
function boardAtTrick(seed: number, board: number, trick: number): PlayState | null {
  const { dealer, vul } = boardConditions(board);
  const hands = boardHands(seed, board, dealer);
  let auction = createAuction(dealer);
  while (!auction.finished) {
    const seat = turnOf(auction);
    auction = applyCall(auction, chooseCall(seat, hands[seat], auction, vul));
  }
  const contract = contractOf(auction);
  if (!contract) return null;
  let play = startPlay(contract, hands);
  const hint = leadHint(auction, play.openingLeader);
  while (play.tricks.length < trick - 1) {
    const opening = play.tricks.length === 0 && play.currentTrick.length === 0;
    play = applyPlay(play, chooseCard(playerView(play), opening ? hint : null));
  }
  return play;
}

describe("sampled double-dummy play", () => {
  it("cashes the defenders' last winner where the rules switched suits", () => {
    // Benchmark seed 1, board 1: 3NT by East. South's 8♠ is the last spade out.
    const state = boardAtTrick(1, 1, 10)!;
    expect(state.turn).toBe("S");
    const view = playerView(state);
    expect(cardKey(chooseCard(view))).toBe("H7");
    expect(cardKey(chooseCardBySampling(view))).toBe("S8");
  });

  it("plays legal cards, the same card for the same view, through whole endgames", () => {
    for (let board = 1; board <= 12; board++) {
      let state = boardAtTrick(4, board, 9);
      if (!state) continue;
      while (!state.finished) {
        const view = playerView(state);
        const card = chooseCardBySampling(view);
        expect(legalPlays(state).some((c) => cardKey(c) === cardKey(card))).toBe(true);
        expect(cardKey(chooseCardBySampling(playerView(state)))).toBe(cardKey(card));
        state = applyPlay(state, card);
      }
    }
  });

  it("leaves the early tricks to the rules", () => {
    const state = boardAtTrick(4, 3, 2)!;
    const view = playerView(state);
    expect(chooseCardBySampling(view)).toEqual(chooseCard(view));
  });

  it("falls back to the rules when the solver budget is too small", () => {
    const state = boardAtTrick(1, 1, 10)!;
    const view = playerView(state);
    const tiny = { endgameTricks: 6, worlds: 8, maxNodes: 10 };
    expect(chooseCardBySampling(view, null, tiny)).toEqual(chooseCard(view));
  });
});
