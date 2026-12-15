import { describe, expect, it } from "vitest";
import { parseCards } from "../src/engine/cards";
import { honorAward, scoreContract, undertrickPenalty } from "../src/engine/scoring";
import type { Contract, Seat, Side } from "../src/engine/types";

const NV = { NS: false, EW: false };
const NSV = { NS: true, EW: false };

function c(partial: Partial<Contract> & Pick<Contract, "level" | "strain">): Contract {
  return { declarer: "S", multiplier: 1, ...partial };
}

function side(score: ReturnType<typeof scoreContract>, which: Side) {
  return { below: score.below[which], above: score.above[which] };
}

describe("rubber scoring", () => {
  it("scores contracted tricks below the line and overtricks above it", () => {
    expect(side(scoreContract({ contract: c({ level: 1, strain: "C" }), tricksWonByDeclarer: 7, vulnerable: NV }), "NS")).toEqual({ below: 20, above: 0 });
    expect(side(scoreContract({ contract: c({ level: 1, strain: "C" }), tricksWonByDeclarer: 8, vulnerable: NV }), "NS")).toEqual({ below: 20, above: 20 });
    expect(side(scoreContract({ contract: c({ level: 1, strain: "NT" }), tricksWonByDeclarer: 7, vulnerable: NV }), "NS")).toEqual({ below: 40, above: 0 });
    expect(side(scoreContract({ contract: c({ level: 1, strain: "NT" }), tricksWonByDeclarer: 9, vulnerable: NV }), "NS")).toEqual({ below: 40, above: 60 });
    expect(side(scoreContract({ contract: c({ level: 3, strain: "NT" }), tricksWonByDeclarer: 9, vulnerable: NV }), "NS")).toEqual({ below: 100, above: 0 });
    expect(side(scoreContract({ contract: c({ level: 4, strain: "H" }), tricksWonByDeclarer: 10, vulnerable: NV }), "NS")).toEqual({ below: 120, above: 0 });
    expect(side(scoreContract({ contract: c({ level: 5, strain: "C" }), tricksWonByDeclarer: 11, vulnerable: NV }), "NS")).toEqual({ below: 100, above: 0 });
    expect(side(scoreContract({ contract: c({ level: 4, strain: "S" }), tricksWonByDeclarer: 11, vulnerable: NV }), "NS")).toEqual({ below: 120, above: 30 });
  });

  it("doubles and redoubles the trick score and pays the insult only if made", () => {
    const made = scoreContract({
      contract: c({ level: 2, strain: "H", multiplier: 2 }),
      tricksWonByDeclarer: 8,
      vulnerable: NV,
    });
    expect(side(made, "NS")).toEqual({ below: 120, above: 50 });
    expect(made.completesGame).toBe(true);

    const redoubled = scoreContract({
      contract: c({ level: 2, strain: "H", multiplier: 4 }),
      tricksWonByDeclarer: 8,
      vulnerable: NV,
    });
    expect(side(redoubled, "NS")).toEqual({ below: 240, above: 100 });

    const nt = scoreContract({
      contract: c({ level: 1, strain: "NT", multiplier: 2 }),
      tricksWonByDeclarer: 7,
      vulnerable: NV,
    });
    expect(side(nt, "NS")).toEqual({ below: 80, above: 50 });
    expect(nt.completesGame).toBe(false);
  });

  it("scores doubled overtricks by vulnerability, not by trick value", () => {
    const nv = scoreContract({
      contract: c({ level: 4, strain: "S", multiplier: 2 }),
      tricksWonByDeclarer: 11,
      vulnerable: NV,
    });
    expect(side(nv, "NS")).toEqual({ below: 240, above: 150 });

    const vul = scoreContract({
      contract: c({ level: 4, strain: "S", multiplier: 2 }),
      tricksWonByDeclarer: 11,
      vulnerable: NSV,
    });
    expect(side(vul, "NS")).toEqual({ below: 240, above: 250 });

    const xx = scoreContract({
      contract: c({ level: 4, strain: "S", multiplier: 4 }),
      tricksWonByDeclarer: 11,
      vulnerable: NV,
    });
    expect(side(xx, "NS")).toEqual({ below: 480, above: 300 });
  });

  it("uses the modern undertrick table", () => {
    expect(undertrickPenalty(1, 1, false)).toBe(50);
    expect(undertrickPenalty(2, 1, true)).toBe(200);
    expect(undertrickPenalty(1, 2, false)).toBe(100);
    expect(undertrickPenalty(2, 2, false)).toBe(300);
    expect(undertrickPenalty(3, 2, false)).toBe(500);
    expect(undertrickPenalty(4, 2, false)).toBe(800);
    expect(undertrickPenalty(1, 2, true)).toBe(200);
    expect(undertrickPenalty(2, 2, true)).toBe(500);
    expect(undertrickPenalty(3, 2, true)).toBe(800);
    expect(undertrickPenalty(1, 4, false)).toBe(200);
    expect(undertrickPenalty(2, 4, true)).toBe(1000);

    const down = scoreContract({
      contract: c({ level: 4, strain: "S", multiplier: 2, declarer: "E" }),
      tricksWonByDeclarer: 8,
      vulnerable: { NS: false, EW: true },
    });
    expect(down.made).toBe(false);
    expect(down.below).toEqual({ NS: 0, EW: 0 });
    expect(down.above.NS).toBe(500);
    expect(down.above.EW).toBe(0);
  });

  it("adds slam bonuses only for a bid and made slam", () => {
    const small = scoreContract({
      contract: c({ level: 6, strain: "S" }),
      tricksWonByDeclarer: 12,
      vulnerable: NV,
    });
    expect(side(small, "NS")).toEqual({ below: 180, above: 500 });

    const smallVul = scoreContract({
      contract: c({ level: 6, strain: "S" }),
      tricksWonByDeclarer: 12,
      vulnerable: NSV,
    });
    expect(smallVul.above.NS).toBe(750);

    const grand = scoreContract({
      contract: c({ level: 7, strain: "NT" }),
      tricksWonByDeclarer: 13,
      vulnerable: NV,
    });
    expect(side(grand, "NS")).toEqual({ below: 220, above: 1000 });

    const grandVul = scoreContract({
      contract: c({ level: 7, strain: "NT" }),
      tricksWonByDeclarer: 13,
      vulnerable: NSV,
    });
    expect(grandVul.above.NS).toBe(1500);

    const notBid = scoreContract({
      contract: c({ level: 4, strain: "S" }),
      tricksWonByDeclarer: 12,
      vulnerable: NV,
    });
    expect(notBid.above.NS).toBe(60);
    const failedSlam = scoreContract({
      contract: c({ level: 6, strain: "S" }),
      tricksWonByDeclarer: 11,
      vulnerable: NV,
    });
    expect(failedSlam.above.NS).toBe(0);
    expect(failedSlam.above.EW).toBe(50);
  });

  it("awards honors to the hand that holds them, including defenders", () => {
    const seats = { N: [], E: [], S: [], W: [] } as Record<Seat, ReturnType<typeof parseCards>>;
    seats.S = parseCards("AS KS QS JS 2S 3S 4S 5S 6S 7S 8S 9S 10S");
    expect(honorAward(seats, c({ level: 4, strain: "S" }))).toMatchObject({ side: "NS", points: 150 });

    seats.S = parseCards("AS KS QS JS 2H");
    expect(honorAward(seats, c({ level: 4, strain: "S" }))).toMatchObject({ side: "NS", points: 100 });

    seats.W = parseCards("AS KS QS JS");
    seats.S = [];
    expect(honorAward(seats, c({ level: 4, strain: "S", declarer: "S" }))).toMatchObject({ side: "EW", points: 100 });

    seats.N = parseCards("AC AD AH AS");
    expect(honorAward(seats, c({ level: 3, strain: "NT" }))).toMatchObject({ side: "NS", points: 150 });
    expect(honorAward(seats, c({ level: 4, strain: "H" }))?.reason).not.toBe("four aces in one hand");
  });

  it("returns an empty score when the deal is passed out", () => {
    const score = scoreContract({ contract: null, tricksWonByDeclarer: 0, vulnerable: NV });
    expect(score.resultText).toBe("Passed out");
    expect(score.below).toEqual({ NS: 0, EW: 0 });
    expect(score.above).toEqual({ NS: 0, EW: 0 });
  });

  it("completes a game from an existing partscore", () => {
    const score = scoreContract({
      contract: c({ level: 2, strain: "H" }),
      tricksWonByDeclarer: 8,
      vulnerable: NV,
      partscore: { NS: 40, EW: 0 },
    });
    expect(score.below.NS).toBe(60);
    expect(score.completesGame).toBe(true);
  });
});
