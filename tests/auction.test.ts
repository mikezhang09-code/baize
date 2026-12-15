import { describe, expect, it } from "vitest";
import {
  applyCall,
  contractOf,
  createAuction,
  describeCall,
  legalCalls,
  turnOf,
} from "../src/engine/auction";
import type { Call } from "../src/engine/types";

const PASS: Call = { type: "pass" };
const X: Call = { type: "double" };
const XX: Call = { type: "redouble" };

function b(level: number, strain: "C" | "D" | "H" | "S" | "NT"): Call {
  return { type: "bid", level, strain };
}

function run(dealer: "N" | "E" | "S" | "W", calls: Call[]) {
  let state = createAuction(dealer);
  for (const call of calls) state = applyCall(state, call);
  return state;
}

describe("auction laws", () => {
  it("starts with the dealer and rotates clockwise", () => {
    let state = createAuction("E");
    expect(turnOf(state)).toBe("E");
    state = applyCall(state, PASS);
    expect(turnOf(state)).toBe("S");
  });

  it("ends when four players pass without a bid", () => {
    const state = run("N", [PASS, PASS, PASS, PASS]);
    expect(state.finished).toBe(true);
    expect(state.passedOut).toBe(true);
    expect(contractOf(state)).toBeNull();
  });

  it("ends after a bid and three passes", () => {
    const state = run("N", [b(1, "H"), PASS, PASS, PASS]);
    expect(state.finished).toBe(true);
    expect(state.passedOut).toBe(false);
    expect(contractOf(state)).toMatchObject({ level: 1, strain: "H", declarer: "N", multiplier: 1 });
  });

  it("does not end while a player still has a call", () => {
    const state = run("N", [b(1, "C"), PASS, PASS]);
    expect(state.finished).toBe(false);
    expect(turnOf(state)).toBe("W");
  });

  it("requires each bid to outrank the last", () => {
    const state = run("S", [b(1, "H")]);
    const legal = legalCalls(state).filter((call) => call.type === "bid");
    expect(legal.some((call) => call.type === "bid" && call.level === 1 && call.strain === "C")).toBe(false);
    expect(legal.some((call) => call.type === "bid" && call.level === 1 && call.strain === "H")).toBe(false);
    expect(legal.some((call) => call.type === "bid" && call.level === 1 && call.strain === "S")).toBe(true);
    expect(legal.some((call) => call.type === "bid" && call.level === 1 && call.strain === "NT")).toBe(true);
    expect(legal.some((call) => call.type === "bid" && call.level === 2 && call.strain === "C")).toBe(true);
    expect(() => applyCall(state, b(1, "C"))).toThrow(/illegal/);
  });

  it("lets only the opponents double, and only partner redouble", () => {
    const opened = run("N", [b(1, "H")]);
    expect(legalCalls(opened).some((call) => call.type === "double")).toBe(true);
    const partner = run("N", [b(1, "H"), PASS]);
    expect(legalCalls(partner).some((call) => call.type === "double")).toBe(false);
    expect(() => applyCall(partner, X)).toThrow(/illegal/);

    const doubled = run("N", [b(1, "H"), X]);
    expect(legalCalls(doubled).some((call) => call.type === "redouble")).toBe(true);
    expect(legalCalls(doubled).some((call) => call.type === "double")).toBe(false);
    const passed = run("N", [b(1, "H"), PASS, PASS]);
    expect(legalCalls(passed).some((call) => call.type === "double")).toBe(true);
  });

  it("scores the multiplier of the final contract and names the first bidder of the strain", () => {
    const doubled = run("W", [b(4, "S"), X, PASS, PASS, PASS]);
    expect(contractOf(doubled)).toMatchObject({ declarer: "W", multiplier: 2, level: 4, strain: "S" });

    const redoubled = run("N", [b(2, "D"), X, XX, PASS, PASS, PASS]);
    expect(contractOf(redoubled)).toMatchObject({ declarer: "N", multiplier: 4 });

    // South jumps to 4♠, but North was the first on the side to bid spades.
    const state = run("N", [
      b(1, "C"),
      PASS,
      b(1, "H"),
      PASS,
      b(1, "S"),
      PASS,
      b(4, "S"),
      PASS,
      PASS,
      PASS,
    ]);
    expect(contractOf(state)?.declarer).toBe("N");
    expect(describeCall(b(4, "S"))).toBe("4♠");
  });

  it("clears a double when a new bid is made", () => {
    const state = run("N", [b(1, "H"), X, b(2, "H"), PASS, PASS, PASS]);
    expect(contractOf(state)).toMatchObject({ level: 2, strain: "H", multiplier: 1, declarer: "N" });
  });
});
