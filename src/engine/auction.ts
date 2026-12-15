import { leftOf, sideOf } from "./cards";
import {
  STRAINS,
  type AuctionState,
  type Bid,
  type Call,
  type Contract,
  type Seat,
  type Strain,
} from "./types";

const STRAIN_ORDER: Record<Strain, number> = { C: 0, D: 1, H: 2, S: 3, NT: 4 };

/** 0 for 1♣ through 34 for 7NT. */
export function bidIndex(level: number, strain: Strain): number {
  return (level - 1) * 5 + STRAIN_ORDER[strain];
}

export function bidFromIndex(index: number): Bid {
  const level = Math.floor(index / 5) + 1;
  const strain = STRAINS[index % 5]!;
  return { type: "bid", level, strain };
}

export function callsEqual(a: Call, b: Call): boolean {
  if (a.type !== b.type) return false;
  if (a.type === "bid" && b.type === "bid") return a.level === b.level && a.strain === b.strain;
  return true;
}

export function createAuction(dealer: Seat): AuctionState {
  return { dealer, calls: [], finished: false, passedOut: false };
}

export function turnOf(state: AuctionState): Seat {
  let seat = state.dealer;
  for (let i = 0; i < state.calls.length; i++) seat = leftOf(seat);
  return seat;
}

export interface BidEntry {
  seat: Seat;
  level: number;
  strain: Strain;
}

export function bidHistory(state: AuctionState): BidEntry[] {
  const history: BidEntry[] = [];
  for (const entry of state.calls) {
    if (entry.call.type === "bid") {
      history.push({ seat: entry.seat, level: entry.call.level, strain: entry.call.strain });
    }
  }
  return history;
}

export function lastBid(state: AuctionState): BidEntry | null {
  const history = bidHistory(state);
  return history[history.length - 1] ?? null;
}

/** State of the last bid only. A new bid clears a previous double. */
export function penaltyState(state: AuctionState): "none" | "doubled" | "redoubled" {
  for (let i = state.calls.length - 1; i >= 0; i--) {
    const kind = state.calls[i]!.call.type;
    if (kind === "redouble") return "redoubled";
    if (kind === "double") return "doubled";
    if (kind === "bid") return "none";
  }
  return "none";
}

function auctionStatus(calls: AuctionState["calls"]): { finished: boolean; passedOut: boolean } {
  if (calls.length < 4) return { finished: false, passedOut: false };
  const anyBid = calls.some((entry) => entry.call.type === "bid");
  if (!anyBid && calls.slice(-4).every((entry) => entry.call.type === "pass")) {
    return { finished: true, passedOut: true };
  }
  if (anyBid && calls.slice(-3).every((entry) => entry.call.type === "pass")) {
    return { finished: true, passedOut: false };
  }
  return { finished: false, passedOut: false };
}

export function legalCalls(state: AuctionState): Call[] {
  if (state.finished) return [];
  const calls: Call[] = [{ type: "pass" }];
  const last = lastBid(state);
  const doubled = penaltyState(state);
  const turn = turnOf(state);
  if (last && doubled === "none" && sideOf(last.seat) !== sideOf(turn)) {
    calls.push({ type: "double" });
  }
  if (last && doubled === "doubled" && sideOf(last.seat) === sideOf(turn)) {
    calls.push({ type: "redouble" });
  }
  const start = last ? bidIndex(last.level, last.strain) + 1 : 0;
  for (let index = start; index <= 34; index++) calls.push(bidFromIndex(index));
  return calls;
}

export function isLegalCall(state: AuctionState, call: Call): boolean {
  return legalCalls(state).some((candidate) => callsEqual(candidate, call));
}

export function applyCall(state: AuctionState, call: Call): AuctionState {
  if (state.finished) throw new Error("auction is already finished");
  if (!isLegalCall(state, call)) throw new Error(`illegal call: ${describeCall(call)}`);
  const calls = [...state.calls, { seat: turnOf(state), call }];
  const status = auctionStatus(calls);
  return { dealer: state.dealer, calls, finished: status.finished, passedOut: status.passedOut };
}

/**
 * Declarer is the first player on the contracting side who named the final strain,
 * not necessarily the player who made the last bid.
 */
export function contractOf(state: AuctionState): Contract | null {
  if (!state.finished || state.passedOut) return null;
  const history = bidHistory(state);
  const last = history[history.length - 1];
  if (!last) return null;
  const declarer = history.find(
    (entry) => entry.strain === last.strain && sideOf(entry.seat) === sideOf(last.seat),
  );
  if (!declarer) return null;
  const doubled = penaltyState(state);
  const multiplier = doubled === "redoubled" ? 4 : doubled === "doubled" ? 2 : 1;
  return { level: last.level, strain: last.strain, declarer: declarer.seat, multiplier };
}

export function describeCall(call: Call): string {
  if (call.type === "pass") return "Pass";
  if (call.type === "double") return "Double";
  if (call.type === "redouble") return "Redouble";
  const glyph = call.strain === "NT" ? "NT" : { C: "♣", D: "♦", H: "♥", S: "♠" }[call.strain];
  return `${call.level}${glyph}`;
}

export function formatContract(contract: Contract): string {
  const glyph =
    contract.strain === "NT" ? "NT" : { C: "♣", D: "♦", H: "♥", S: "♠" }[contract.strain];
  const risk = contract.multiplier === 4 ? " XX" : contract.multiplier === 2 ? " X" : "";
  return `${contract.level}${glyph}${risk}`;
}

export function gameLevel(strain: Strain): number {
  if (strain === "C" || strain === "D") return 5;
  if (strain === "NT") return 3;
  return 4;
}

export function isGameLevel(level: number, strain: Strain): boolean {
  return level >= gameLevel(strain);
}
