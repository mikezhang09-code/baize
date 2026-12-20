import { describe, expect, it } from "vitest";
import { boardConditions, boardHands } from "../bench/match";
import { chooseCall } from "../src/engine/ai/bid";
import { chooseCard, leadHint, PLAY_RULES } from "../src/engine/ai/playCard";
import { chooseCardBySampling, DEFAULT_SAMPLER, sampleLayouts, type Layout } from "../src/engine/ai/sampler";
import { applyCall, contractOf, createAuction, turnOf } from "../src/engine/auction";
import { cardKey } from "../src/engine/cards";
import { applyPlay, legalPlays, playerView, startPlay } from "../src/engine/play";
import type { Card, PlayState } from "../src/engine/types";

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
    // Benchmark seed 1, board 1: 3NT by East. South's 8♠ is the last spade out. The position
    // comes from declarer's play before it kept its stoppers and chose its suit by length.
    const saved = { ...PLAY_RULES };
    Object.assign(PLAY_RULES, { keepStopper: false, developBestSuit: false });
    const state = (() => {
      try {
        return boardAtTrick(1, 1, 10)!;
      } finally {
        Object.assign(PLAY_RULES, saved);
      }
    })();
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
  }, 30_000);

  it("leaves the early tricks to the rules", () => {
    const state = boardAtTrick(4, 3, 2)!;
    const view = playerView(state);
    expect(chooseCardBySampling(view)).toEqual(chooseCard(view));
  });

  it("falls back to the rules when the solver budget is too small", () => {
    const state = boardAtTrick(1, 1, 10)!;
    const view = playerView(state);
    const tiny = { endgameTricks: 6, worlds: 8, maxNodes: 10, candidates: 0, playReads: 0 };
    expect(chooseCardBySampling(view, null, tiny)).toEqual(chooseCard(view));
  });
});

describe("layouts that fit the bidding", () => {
  it("gives a hidden 1NT opener fifteen to seventeen points", () => {
    let checked = 0;
    for (let board = 1; board <= 400 && checked < 3; board++) {
      const { dealer, vul } = boardConditions(board);
      const hands = boardHands(6, board, dealer);
      let auction = createAuction(dealer);
      while (!auction.finished) {
        const seat = turnOf(auction);
        auction = applyCall(auction, chooseCall(seat, hands[seat], auction, vul));
      }
      const opening = auction.calls.find((entry) => entry.call.type !== "pass");
      if (!opening || opening.call.type !== "bid" || opening.call.level !== 1 || opening.call.strain !== "NT") continue;
      const state = boardAtTrick(6, board, 8);
      if (!state) continue;
      const view = playerView(state);
      if (view.hands[opening.seat]) continue;
      checked += 1;

      const played = state.tricks.flatMap((trick) => trick.cards).filter((play) => play.seat === opening.seat);
      const dealt = (layout: Layout) => [...layout.hands[opening.seat], ...played.map((play) => play.card)];
      const fits = (layout: Layout) => {
        const points = hcp(dealt(layout));
        return points >= 15 && points <= 17;
      };
      const options = { ...DEFAULT_SAMPLER, worlds: 12 };
      const weighted = sampleLayouts(view, options, { auction, vul });
      const blind = sampleLayouts(view, { ...options, candidates: 0 });
      expect(weighted.filter((layout) => layout.weight === 1).every(fits)).toBe(true);
      expect(weighted.filter(fits).length).toBeGreaterThan(blind.filter(fits).length);
    }
    expect(checked).toBe(3);
  });
});

function hcp(cards: Card[]): number {
  return cards.reduce((sum, card) => sum + Math.max(0, card.rank - 10), 0);
}

describe("layouts that fit the cards played", () => {
  /** Share of hidden cards a layout places in the hand that really holds them, weighted. */
  function accuracy(state: PlayState, layouts: Layout[]): number {
    let right = 0;
    let total = 0;
    for (const layout of layouts) {
      for (const seat of ["N", "E", "S", "W"] as const) {
        if (playerView(state).hands[seat]) continue;
        const real = new Set(state.hands[seat].map(cardKey));
        for (const card of layout.hands[seat]) {
          total += layout.weight;
          if (real.has(cardKey(card))) right += layout.weight;
        }
      }
    }
    return right / total;
  }

  it("places the hidden cards closer to the real deal than the bidding alone", () => {
    let withPlay = 0;
    let biddingOnly = 0;
    for (let board = 1; board <= 24; board++) {
      const state = boardAtTrick(6, board, 8);
      if (!state) continue;
      const { vul } = boardConditions(board);
      const view = playerView(state);
      const bidding = { auction: auctionFor(6, board), vul };
      withPlay += accuracy(state, sampleLayouts(view, DEFAULT_SAMPLER, bidding));
      biddingOnly += accuracy(state, sampleLayouts(view, { ...DEFAULT_SAMPLER, playReads: 0 }, bidding));
    }
    expect(withPlay).toBeGreaterThan(biddingOnly);
  }, 30_000);
});

function auctionFor(seed: number, board: number) {
  const { dealer, vul } = boardConditions(board);
  const hands = boardHands(seed, board, dealer);
  let auction = createAuction(dealer);
  while (!auction.finished) {
    const seat = turnOf(auction);
    auction = applyCall(auction, chooseCall(seat, hands[seat], auction, vul));
  }
  return auction;
}
