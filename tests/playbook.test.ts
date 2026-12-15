import { describe, expect, it } from "vitest";
import { suggestedGuide } from "../src/ui/playbook";
import type { Contract, PlayState } from "../src/engine/types";

function play(partial: Pick<Contract, "strain" | "declarer">): PlayState {
  const contract: Contract = { level: 3, multiplier: 1, ...partial };
  return {
    contract,
    hands: { N: [], E: [], S: [], W: [] },
    trump: contract.strain === "NT" ? null : contract.strain,
    turn: "W",
    leader: "W",
    openingLeader: "W",
    currentTrick: [],
    tricks: [],
    tricksWon: { N: 0, E: 0, S: 0, W: 0 },
    dummy: contract.declarer === "N" ? "S" : contract.declarer === "S" ? "N" : contract.declarer === "E" ? "W" : "E",
    dummyVisible: true,
    finished: false,
  };
}

describe("play book", () => {
  it("opens on defence when South is not declaring", () => {
    expect(suggestedGuide({ phase: "play", play: play({ strain: "H", declarer: "E" }) })).toBe("defense");
  });

  it("opens on notrump when South declares notrump, and on trump in a suit", () => {
    expect(suggestedGuide({ phase: "play", play: play({ strain: "NT", declarer: "S" }) })).toBe("nt");
    expect(suggestedGuide({ phase: "resolve", play: play({ strain: "S", declarer: "N" }) })).toBe("trump");
  });

  it("opens on habits during the auction and on the plan otherwise", () => {
    expect(suggestedGuide({ phase: "bid", play: null })).toBe("habits");
    expect(suggestedGuide({ phase: "result", play: null })).toBe("plan");
  });
});
