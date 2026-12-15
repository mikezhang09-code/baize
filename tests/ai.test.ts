import { describe, expect, it } from "vitest";
import { chooseCall } from "../src/engine/ai/bid";
import { chooseCard } from "../src/engine/ai/playCard";
import { playDeal, playRubber } from "../src/engine/ai/auto";
import { applyCall, createAuction } from "../src/engine/auction";
import { createDeck, dealHands, parseCards, shuffle } from "../src/engine/cards";
import { applyPlay, legalPlays, startPlay } from "../src/engine/play";
import { contractedTrickScore } from "../src/engine/scoring";
import type { Call, Card, Seat } from "../src/engine/types";

const NV = { NS: false, EW: false };

function cards(text: string): Card[] {
  const parsed = parseCards(text);
  if (parsed.length !== 13) throw new Error(`hand has ${parsed.length} cards`);
  return parsed;
}

function opening(hand: string, seat: Seat = "S"): Call {
  return chooseCall(seat, cards(hand), createAuction(seat), NV);
}

describe("partnership bidding", () => {
  it("passes a worthless hand, opens 1NT with a balanced 15–17, and opens a five-card major", () => {
    expect(opening("2S 3S 4S 5S 2H 3H 4H 5H 2D 3D 4D 2C 3C")).toEqual({ type: "pass" });
    expect(opening("AS KS 3S 2S AH 5H 4H KD 7D 6D QC 8C 4C")).toEqual({
      type: "bid",
      level: 1,
      strain: "NT",
    });
    expect(opening("AS QS JS 4S 3S KH 5H 4H AD 7D 6D KC 8C")).toEqual({
      type: "bid",
      level: 1,
      strain: "S",
    });
  });

  it("opens a seven-card weak hand at the three level", () => {
    expect(opening("KS QS JS TS 9S 8S 7S 4H 2D 3D QC 8C 2C")).toEqual({
      type: "bid",
      level: 3,
      strain: "S",
    });
  });

  it("raises partner's major by range and answers 1NT with Stayman", () => {
    let auction = createAuction("S");
    auction = applyCall(auction, { type: "bid", level: 1, strain: "S" });
    auction = applyCall(auction, { type: "pass" });
    const limit = "KS QS 4S AH 3H 2H AD 6D 5D 4D 9C 8C 2C";
    expect(chooseCall("N", cards("KS 8S 4S QH 3H 2H AD 6D 5D 4D 9C 8C 2C"), auction, NV)).toEqual({
      type: "bid",
      level: 2,
      strain: "S",
    });
    expect(chooseCall("N", cards(limit), auction, NV).type).toBe("bid");
    expect(chooseCall("N", cards(limit), auction, NV)).toMatchObject({ level: 4, strain: "S" });

    let nt = createAuction("S");
    nt = applyCall(nt, { type: "bid", level: 1, strain: "NT" });
    nt = applyCall(nt, { type: "pass" });
    expect(chooseCall("N", cards("AS KS 4S 3S AH 5H 4H 2H 6D 5D 9C 8C 2C"), nt, NV)).toEqual({
      type: "bid",
      level: 2,
      strain: "C",
    });
  });

  it("rebids 2NT with a balanced 18–19 after a one-level response", () => {
    const hand = cards("AS KS 4S 3S AH QH 2H KD 4D 3D KC 6C 5C");
    let auction = createAuction("S");
    expect(chooseCall("S", hand, auction, NV)).toEqual({ type: "bid", level: 1, strain: "C" });
    auction = applyCall(auction, { type: "bid", level: 1, strain: "C" });
    auction = applyCall(auction, { type: "pass" });
    auction = applyCall(auction, { type: "bid", level: 1, strain: "H" });
    auction = applyCall(auction, { type: "pass" });
    expect(chooseCall("S", hand, auction, NV)).toEqual({ type: "bid", level: 2, strain: "NT" });
  });
});

describe("robot table", () => {
  it("always calls and plays legally through a full deal", () => {
    for (let seed = 1; seed <= 25; seed++) {
      const hands = dealHands(shuffle(createDeck(), seed), "N");
      const outcome = playDeal(hands, "N", NV);
      expect(outcome.auction.finished).toBe(true);
      if (!outcome.contract || !outcome.play) {
        expect(outcome.score.resultText).toBe("Passed out");
        continue;
      }
      expect(outcome.play.finished).toBe(true);
      expect(outcome.play.tricks).toHaveLength(13);
      const won = Object.values(outcome.play.tricksWon).reduce((sum, n) => sum + n, 0);
      expect(won).toBe(13);
      if (outcome.score.made) {
        expect(outcome.score.below[outcome.score.declaringSide!]).toBe(contractedTrickScore(outcome.contract));
      } else {
        expect(outcome.score.below).toEqual({ NS: 0, EW: 0 });
      }
    }
  });

  it("follows suit when it has the suit led", () => {
    const hands = {
      N: parseCards("AS KS QS JS TS 9S 8S AD KD QD 9D 8D 7D"),
      E: parseCards("2S 3S 4S 5S 6S 7S 2H 3H 4H 5H 6H 7H 8H"),
      S: parseCards("AH KH QH JH TH 9H 8H AC KC QC JC TC 9C"),
      W: parseCards("2D 3D 4D 5D 6D 7D 8D 2C 3C 4C 5C 6C 7C"),
    };
    let state = startPlay({ level: 1, strain: "NT", declarer: "S", multiplier: 1 }, hands);
    state = applyPlay(state, legalPlays(state)[0]!);
    const card = chooseCard(state);
    expect(card.suit).toBe(state.currentTrick[0]!.card.suit);
  });

  it("finishes a rubber inside eighty deals", () => {
    for (const seed of [11, 29, 47]) {
      const { rubber, deals } = playRubber(seed, 80);
      expect(deals.length).toBeGreaterThan(0);
      expect(deals.length).toBeLessThanOrEqual(80);
      expect(rubber.rubberOver).toBe(true);
      expect(rubber.nsGames === 2 || rubber.ewGames === 2).toBe(true);
      const total = rubber.above.NS + rubber.banked.NS + rubber.below.NS;
      expect(total).toBeGreaterThan(0);
    }
  });
});
