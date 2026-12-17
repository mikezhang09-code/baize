import { Solver } from "../src/engine/ai/solver";
import { boardConditions, boardHands } from "./match";
import { chooseCall } from "../src/engine/ai/bid";
import { applyCall, contractOf, createAuction, turnOf } from "../src/engine/auction";
import { applyPlay, playerView, startPlay } from "../src/engine/play";
import { chooseCard, leadHint } from "../src/engine/ai/playCard";
import type { PlayState } from "../src/engine/types";
/**
 * npm run bench:solver -- [tricks left] [positions]
 *
 * Times the double-dummy solver on real endgames: benchmark boards bid and played
 * by the rules until the given number of tricks remain, sometimes mid-trick.
 */
declare const process: { argv: string[] };
const args = process.argv.slice(2).filter((arg) => arg !== "--");
const tricksLeft = Number(args[0] ?? 8);
const count = Number(args[1] ?? 30);
const positions: PlayState[] = [];
for (let board = 1; positions.length < count; board++) {
  const { dealer, vul } = boardConditions(board);
  const hands = boardHands(11, board, dealer);
  let auction = createAuction(dealer);
  while (!auction.finished) { const s = turnOf(auction); auction = applyCall(auction, chooseCall(s, hands[s], auction, vul)); }
  const c = contractOf(auction); if (!c) continue;
  let play = startPlay(c, hands);
  const hint = leadHint(auction, play.openingLeader);
  const stop = (13 - tricksLeft) * 4 + (board % 4);
  for (let i = 0; i < stop; i++) play = applyPlay(play, chooseCard(playerView(play), i === 0 ? hint : null));
  positions.push(play);
}
function run(label: string) {
  const t = performance.now(); let nodes = 0; let worst = 0;
  for (const p of positions) {
    const t1 = performance.now();
    const s = new Solver({ hands: p.hands, trump: p.trump, turn: p.turn, currentTrick: p.currentTrick });
    const r = s.solveEach(1e9)!;
    worst = Math.max(worst, performance.now() - t1);
    nodes += s.searched;
    if (r.size === 0) throw new Error("no moves");
  }
  console.log(`${label}: ${tricksLeft} tricks, ${count} positions, avg ${((performance.now() - t) / count).toFixed(1)} ms, worst ${worst.toFixed(0)} ms, avg nodes ${(nodes / count).toFixed(0)}`);
}
run("solver");
