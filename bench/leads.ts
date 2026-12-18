import { Solver } from "../src/engine/ai/solver";
import { boardConditions, boardHands } from "./match";
import { chooseCall } from "../src/engine/ai/bid";
import { applyCall, contractOf, createAuction, turnOf } from "../src/engine/auction";
import { playerView, startPlay } from "../src/engine/play";
import { chooseCard, leadHint } from "../src/engine/ai/playCard";
import { cardKey, sideOf } from "../src/engine/cards";
import type { Call, Card, Seat } from "../src/engine/types";

/**
 * npm run bench:leads -- <seed> <first board> <last board> [seconds per deal]
 *
 * Builds a study of opening leads: bids each board with the robots, then solves the
 * real deal double-dummy after each card the opening leader could lead. Prints one
 * JSON line per board with the auction, the hands, the rules' lead, and the
 * defenders' tricks after every lead. Deals the solver cannot finish in time are
 * skipped. Each deal takes seconds to minutes, so run ranges in parallel.
 */
declare const process: { argv: string[] };
const args = process.argv.slice(2).filter((arg) => arg !== "--");
const seed = Number(args[0] ?? 1);
const first = Number(args[1] ?? 1);
const last = Number(args[2] ?? 10);
const seconds = Number(args[3] ?? 120);

const callText = (call: Call) => (call.type === "bid" ? `${call.level}${call.strain}` : call.type === "pass" ? "P" : call.type === "double" ? "X" : "XX");
const handText = (cards: Card[]) => cards.map(cardKey).join(" ");

for (let board = first; board <= last; board++) {
  const { dealer, vul } = boardConditions(board);
  const hands = boardHands(seed, board, dealer);
  let auction = createAuction(dealer);
  while (!auction.finished) {
    const seat = turnOf(auction);
    auction = applyCall(auction, chooseCall(seat, hands[seat], auction, vul));
  }
  const contract = contractOf(auction);
  if (!contract) continue;
  const play = startPlay(contract, hands);
  const leader = play.openingLeader;
  const rule = chooseCard(playerView(play), leadHint(auction, leader));
  const started = performance.now();
  const solver = new Solver({ hands: play.hands, trump: play.trump, turn: play.turn, currentTrick: [] });
  const each = solver.solveEach(2_000_000_000, started + seconds * 1000);
  if (!each) {
    console.error(`board ${board}: not solved in ${seconds} s`);
    continue;
  }
  const defenders: Record<string, number> = {};
  for (const [key, ns] of each) defenders[key] = sideOf(leader) === "NS" ? ns : 13 - ns;
  console.log(JSON.stringify({
    seed, board, dealer, vul,
    calls: auction.calls.map((entry) => callText(entry.call)),
    contract: { level: contract.level, strain: contract.strain, declarer: contract.declarer, multiplier: contract.multiplier },
    leader,
    hands: Object.fromEntries((["N", "E", "S", "W"] as Seat[]).map((seat) => [seat, handText(hands[seat])])),
    rule: cardKey(rule),
    defenders,
    ms: Math.round(performance.now() - started),
  }));
}
