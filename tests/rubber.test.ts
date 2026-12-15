import { describe, expect, it } from "vitest";
import { abandonRubber, applyDeal, newRubber, totals, vulnerability } from "../src/engine/rubber";
import { scoreContract } from "../src/engine/scoring";
import type { Contract, RubberState } from "../src/engine/types";

function make(rubber: RubberState, partial: Partial<Contract> & Pick<Contract, "level" | "strain" | "declarer">, tricks: number) {
  const contract: Contract = { multiplier: 1, ...partial };
  const score = scoreContract({
    contract,
    tricksWonByDeclarer: tricks,
    vulnerable: vulnerability(rubber),
    partscore: rubber.below,
  });
  return applyDeal(rubber, score);
}

describe("rubber progression", () => {
  it("carries a partscore, then draws a line that freezes both sides", () => {
    let rubber = newRubber(1);
    rubber = { ...rubber, dealer: "N" };
    rubber = make(rubber, { level: 1, strain: "NT", declarer: "S" }, 7);
    expect(rubber.below.NS).toBe(40);
    expect(rubber.nsGames).toBe(0);
    expect(totals(rubber).NS).toBe(40);

    rubber = { ...rubber, below: { NS: 60, EW: 40 }, banked: { NS: 0, EW: 0 }, above: { NS: 0, EW: 0 } };
    rubber = make(rubber, { level: 2, strain: "S", declarer: "S" }, 8);
    expect(rubber.nsGames).toBe(1);
    expect(rubber.ewGames).toBe(0);
    expect(rubber.below).toEqual({ NS: 0, EW: 0 });
    expect(rubber.banked).toEqual({ NS: 120, EW: 40 });
    expect(totals(rubber)).toEqual({ NS: 120, EW: 40 });
    expect(vulnerability(rubber)).toEqual({ NS: true, EW: false });
  });

  it("pays 700 when the opponents have no game and 500 when they do", () => {
    let rubber = newRubber(2);
    rubber = make(rubber, { level: 4, strain: "H", declarer: "N" }, 10);
    expect(rubber.nsGames).toBe(1);
    rubber = make(rubber, { level: 3, strain: "NT", declarer: "S" }, 9);
    expect(rubber.rubberOver).toBe(true);
    expect(rubber.winner).toBe("NS");
    expect(rubber.above.NS).toBe(700);
    expect(totals(rubber).NS).toBe(700 + 120 + 100);

    let fought = newRubber(3);
    fought = make(fought, { level: 4, strain: "H", declarer: "N" }, 10);
    fought = make(fought, { level: 4, strain: "S", declarer: "E" }, 10);
    fought = make(fought, { level: 3, strain: "NT", declarer: "S" }, 9);
    expect(fought.winner).toBe("NS");
    expect(fought.above.NS).toBe(500);
    expect(fought.nsGames).toBe(2);
    expect(fought.ewGames).toBe(1);
  });

  it("settles an unfinished rubber with 300 for the only game and 100 for the only partscore", () => {
    let rubber = newRubber(4);
    rubber = make(rubber, { level: 4, strain: "H", declarer: "S" }, 10);
    rubber = { ...rubber, below: { NS: 0, EW: 30 }, rubberOver: false };
    const settled = abandonRubber(rubber);
    expect(settled.abandoned).toBe(true);
    expect(settled.above.NS).toBe(300);
    expect(settled.above.EW).toBe(100);
    expect(settled.winner).toBe("NS");
  });

  it("skips the game bonus when both sides have a game, and the partscore bonus when both have one", () => {
    let split = newRubber(8);
    split = make(split, { level: 4, strain: "H", declarer: "S" }, 10);
    split = make(split, { level: 4, strain: "S", declarer: "E" }, 10);
    split = { ...split, below: { NS: 60, EW: 0 }, rubberOver: false };
    const gamesEach = abandonRubber(split);
    expect(gamesEach.above.NS).toBe(100);
    expect(gamesEach.above.EW).toBe(0);

    let bothPartial = newRubber(11);
    bothPartial = { ...bothPartial, below: { NS: 40, EW: 30 } };
    const shared = abandonRubber(bothPartial);
    expect(shared.above).toEqual({ NS: 0, EW: 0 });
    expect(totals(shared)).toEqual({ NS: 40, EW: 30 });
  });

  it("can be won on points by the side that did not score two games", () => {
    let rubber = newRubber(9);
    rubber = make(rubber, { level: 3, strain: "NT", declarer: "S" }, 9);
    rubber = make(rubber, { level: 1, strain: "S", declarer: "S", multiplier: 2 }, 0);
    rubber = make(rubber, { level: 3, strain: "NT", declarer: "S" }, 9);
    expect(rubber.nsGames).toBe(2);
    expect(rubber.ewGames).toBe(0);
    expect(rubber.winner).toBe("EW");
    expect(totals(rubber).EW).toBeGreaterThan(totals(rubber).NS);
  });

  it("rotates the dealer after every deal, including a pass-out", () => {
    let rubber = newRubber(5);
    rubber = { ...rubber, dealer: "W" };
    const passed = scoreContract({ contract: null, tricksWonByDeclarer: 0, vulnerable: vulnerability(rubber) });
    rubber = applyDeal(rubber, passed);
    expect(rubber.dealer).toBe("N");
    expect(totals(rubber)).toEqual({ NS: 0, EW: 0 });
  });
});
