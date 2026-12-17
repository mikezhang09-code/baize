import { boardConditions, boardHands } from "./match";
import { chooseCall } from "../src/engine/ai/bid";
import { applyCall, createAuction, turnOf } from "../src/engine/auction";
import { handDiagram } from "../src/engine/cards";
import { cardHcp } from "../src/engine/ai/evaluate";
import type { Seat } from "../src/engine/types";
/**
 * npm run bench:auctions -- <seed> <board> [board ...]
 *
 * Prints each board's four hands with their points and the robots' auction, for
 * reading what the bidding did on boards the benchmark or the report flags.
 */
declare const process: { argv: string[] };
const [seed, ...boards] = process.argv.slice(2).filter((a) => a !== "--").map(Number);
for (const board of boards) {
  const { dealer, vul } = boardConditions(board);
  const hands = boardHands(seed!, board!, dealer);
  let a = createAuction(dealer);
  while (!a.finished) { const s = turnOf(a); a = applyCall(a, chooseCall(s, hands[s], a, vul)); }
  console.log(`--- board ${board} dealer ${dealer} vul NS ${vul.NS} EW ${vul.EW}`);
  for (const s of ["N", "E", "S", "W"] as Seat[]) console.log(` ${s} ${String(hands[s].reduce((t, c) => t + cardHcp(c.rank), 0)).padStart(2)}  ${handDiagram(hands[s]).join("  ")}`);
  console.log("  " + a.calls.map((c) => `${c.seat}:${c.call.type === "bid" ? c.call.level + c.call.strain : c.call.type === "pass" ? "-" : c.call.type === "double" ? "X" : "XX"}`).join(" "));
}
