import { describe, expect, it } from "vitest";
import { baseline, boardConditions, duplicateScore, imps, teamFromSpec, teamMatch } from "../bench/match";
import { PLAY_RULES } from "../src/engine/ai/playCard";
import type { Contract, Seat, Strain } from "../src/engine/types";

const NONE = { NS: false, EW: false };
const ALL = { NS: true, EW: true };

function contract(level: number, strain: Strain, declarer: Seat, multiplier: 1 | 2 | 4 = 1): Contract {
  return { level, strain, declarer, multiplier } as Contract;
}

describe("benchmark scoring", () => {
  it("scores boards as duplicate from North-South's side", () => {
    expect(duplicateScore(contract(4, "S", "N"), 10, NONE)).toBe(420);
    expect(duplicateScore(contract(3, "NT", "S"), 10, ALL)).toBe(630);
    expect(duplicateScore(contract(1, "NT", "N"), 7, NONE)).toBe(90);
    expect(duplicateScore(contract(2, "H", "S", 2), 8, NONE)).toBe(470);
    expect(duplicateScore(contract(4, "S", "N"), 8, ALL)).toBe(-200);
    expect(duplicateScore(contract(3, "NT", "N", 2), 6, NONE)).toBe(-500);
    expect(duplicateScore(contract(6, "S", "S"), 12, ALL)).toBe(1430);
    expect(duplicateScore(contract(4, "H", "E"), 10, NONE)).toBe(-420);
    expect(duplicateScore(null, 0, NONE)).toBe(0);
  });

  it("converts score differences to IMPs", () => {
    expect(imps(10)).toBe(0);
    expect(imps(20)).toBe(1);
    expect(imps(-50)).toBe(-2);
    expect(imps(470)).toBe(10);
    expect(imps(1430)).toBe(16);
    expect(imps(5000)).toBe(24);
  });

  it("rotates dealer and vulnerability like duplicate boards", () => {
    expect(boardConditions(1)).toEqual({ dealer: "N", vul: NONE });
    expect(boardConditions(2)).toEqual({ dealer: "E", vul: { NS: true, EW: false } });
    expect(boardConditions(4)).toEqual({ dealer: "W", vul: ALL });
    expect(boardConditions(17)).toEqual(boardConditions(1));
  });
});

describe("team match", () => {
  it("scores a team against itself as a dead heat", () => {
    const summary = teamMatch(baseline, baseline, { boards: 40, seed: 5 });
    expect(summary.imps).toBe(0);
    expect(summary.swings).toBe(0);
    expect(summary.sameContract.boards).toBe(40);
  });

  it("reads rule switches and rejects unknown ones", () => {
    expect(teamFromSpec("play:smartDiscard=false").name).toBe("play:smartDiscard=false");
    expect(() => teamFromSpec("play:noSuchRule=false")).toThrow(/unknown play rule/);
    expect(() => teamFromSpec("play:smartDiscard=maybe")).toThrow(/=true or =false/);
    expect(() => teamFromSpec("expert")).toThrow(/unknown team/);
  });

  it("leaves the shared rule switches as it found them", () => {
    const before = { ...PLAY_RULES };
    teamMatch(baseline, teamFromSpec("play:secondHandRuff=false,smartDiscard=false"), { boards: 40, seed: 5 });
    expect(PLAY_RULES).toEqual(before);
  });
});
