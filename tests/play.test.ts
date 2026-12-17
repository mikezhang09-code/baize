import { describe, expect, it } from "vitest";
import { parseCard, shuffle, createDeck, dealHands } from "../src/engine/cards";
import { applyPlay, legalPlays, playerView, startPlay, trickWinner } from "../src/engine/play";
import type { Card, Contract, Seat } from "../src/engine/types";

function contract(declarer: Seat, strain: Contract["strain"] = "H"): Contract {
  return { level: 4, strain, declarer, multiplier: 1 };
}

function hand(codes: string[]): Card[] {
  return codes.map(parseCard);
}

describe("play laws", () => {
  it("leads from the left of declarer and hides dummy until the opening lead", () => {
    const hands = { N: hand(["2C"]), E: hand(["3C"]), S: hand(["4C"]), W: hand(["5C"]) };
    const state = startPlay(contract("S"), hands);
    expect(state.turn).toBe("W");
    expect(state.dummy).toBe("N");
    expect(state.dummyVisible).toBe(false);
    const led = applyPlay(state, parseCard("5C"));
    expect(led.dummyVisible).toBe(true);
    expect(led.turn).toBe("N");
  });

  it("requires a follow of the suit led and lets a trump win", () => {
    const hands = {
      N: hand(["AH", "2C"]),
      E: hand(["3D", "KC"]),
      S: hand(["4H", "AC"]),
      W: hand(["5H", "2D"]),
    };
    let state = startPlay(contract("S", "H"), hands);
    expect(state.turn).toBe("W");
    state = applyPlay(state, parseCard("5H"));
    expect(legalPlays(state).map((card) => card.rank)).toEqual([14]);
    expect(() => applyPlay(state, parseCard("2C"))).toThrow(/illegal/);
    state = applyPlay(state, parseCard("AH"));
    state = applyPlay(state, parseCard("3D"));
    state = applyPlay(state, parseCard("4H"));
    expect(state.tricks).toHaveLength(1);
    expect(state.tricks[0]!.winner).toBe("N");
    expect(state.turn).toBe("N");
  });

  it("ranks a trump above the ace of the suit led, and the highest trump if several are played", () => {
    const led = { seat: "W" as const, card: parseCard("AC") };
    const smallTrump = { seat: "N" as const, card: parseCard("2H") };
    const biggerTrump = { seat: "E" as const, card: parseCard("3H") };
    const discard = { seat: "S" as const, card: parseCard("KD") };
    expect(trickWinner([led, smallTrump, biggerTrump, discard], "H")).toBe("E");
    expect(
      trickWinner(
        [
          { seat: "W", card: parseCard("2C") },
          { seat: "N", card: parseCard("3D") },
          { seat: "E", card: parseCard("KC") },
          { seat: "S", card: parseCard("QC") },
        ],
        null,
      ),
    ).toBe("E");
  });

  it("plays out 13 tricks on random deals when every card is legal", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const hands = dealHands(shuffle(createDeck(), seed), "N");
      let state = startPlay(contract("E", seed % 2 === 0 ? "S" : "NT"), hands);
      expect(state.openingLeader).toBe("S");
      let guard = 0;
      while (!state.finished) {
        const card = legalPlays(state).slice().sort((a, b) => a.rank - b.rank)[0]!;
        state = applyPlay(state, card);
        if (++guard > 52) throw new Error("did not finish");
      }
      const won = Object.values(state.tricksWon).reduce((sum, n) => sum + n, 0);
      expect(won).toBe(13);
      expect(state.tricks).toHaveLength(13);
    }
  });
});

describe("what each player may see", () => {
  const seen = (view: ReturnType<typeof playerView>) => (Object.keys(view.hands) as Seat[]).sort();

  it("shows the opening leader only their own hand", () => {
    const state = startPlay(contract("S"), dealHands(shuffle(createDeck(), 3), "N"));
    const view = playerView(state);
    expect(view.viewer).toBe("W");
    expect(seen(view)).toEqual(["W"]);
    expect(() => legalPlays(view, "S")).toThrow(/not visible/);
  });

  it("faces dummy after the lead, and lets declarer decide for dummy", () => {
    let state = startPlay(contract("S"), dealHands(shuffle(createDeck(), 3), "N"));
    state = applyPlay(state, legalPlays(state)[0]!);
    const dummyTurn = playerView(state);
    expect(dummyTurn.turn).toBe("N");
    expect(dummyTurn.viewer).toBe("S");
    expect(seen(dummyTurn)).toEqual(["N", "S"]);
    state = applyPlay(state, legalPlays(state)[0]!);
    const defender = playerView(state);
    expect(defender.viewer).toBe("E");
    expect(seen(defender)).toEqual(["E", "N"]);
  });

  it("hands out copies, so a robot cannot change the deal", () => {
    const state = startPlay(contract("S"), dealHands(shuffle(createDeck(), 3), "N"));
    playerView(state).hands.W!.length = 0;
    expect(state.hands.W).toHaveLength(13);
  });
});

