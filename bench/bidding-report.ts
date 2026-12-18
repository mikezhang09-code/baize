import { sampler, boardConditions, boardHands, playTable, baseline } from "./match";
import { sideOf } from "../src/engine/cards";
import { cardHcp } from "../src/engine/ai/evaluate";
import type { Card, Seat, Side } from "../src/engine/types";

/**
 * npm run bench:bidding -- [seed] [first board] [last board]
 *
 * Bids and plays boards (rules for the bidding, the endgame player for the cards)
 * and prints one JSON line per board: the contract, tricks, and each side's points,
 * for finding where the auctions go wrong.
 */
declare const process: { argv: string[] };
const args = process.argv.slice(2).filter((arg) => arg !== "--");
const seed = Number(args[0] ?? 21);
const first = Number(args[1] ?? 1);
const last = Number(args[2] ?? 200);
const team = args[3] === "rules" ? baseline : sampler();
const points = (cards: Card[]) => cards.reduce((sum, card) => sum + cardHcp(card.rank), 0);
for (let board = first; board <= last; board++) {
  const { dealer, vul } = boardConditions(board);
  const hands = boardHands(seed, board, dealer);
  const table = playTable(hands, dealer, vul, team, team);
  const hcp: Record<Side, number> = { NS: points(hands.N) + points(hands.S), EW: points(hands.E) + points(hands.W) };
  const fits: Record<Side, number> = { NS: 0, EW: 0 };
  const majorFit: Record<Side, number> = { NS: 0, EW: 0 };
  // Suits where neither partner holds A, Kx, Qxx or Jxxx: a notrump contract's weak spot.
  const unstopped: Record<Side, string> = { NS: "", EW: "" };
  for (const [a, b, side] of [["N", "S", "NS"], ["E", "W", "EW"]] as [Seat, Seat, Side][]) {
    for (const suit of ["S", "H", "D", "C"]) {
      const length = (seat: Seat) => hands[seat].filter((c) => c.suit === suit).length;
      const both = length(a) + length(b);
      fits[side] = Math.max(fits[side], both);
      if (suit === "S" || suit === "H") majorFit[side] = Math.max(majorFit[side], both);
      const stops = (seat: Seat) =>
        hands[seat].some((c) => c.suit === suit && (c.rank === 14 || (c.rank === 13 && length(seat) >= 2) || (c.rank === 12 && length(seat) >= 3) || (c.rank === 11 && length(seat) >= 4)));
      if (!stops(a) && !stops(b)) unstopped[side] += suit;
    }
  }
  const c = table.contract;
  console.log(JSON.stringify({
    board, vul, hcp, fits, majorFit, unstopped,
    contract: c ? `${c.level}${c.strain}${c.multiplier === 2 ? "X" : c.multiplier === 4 ? "XX" : ""}` : null,
    declarer: c ? sideOf(c.declarer) : null,
    tricks: table.tricks,
    score: table.score,
  }));
}
