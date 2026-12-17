import { teamFromSpec, teamMatch, type BoardResult } from "./match";
import { samplerStats } from "../src/engine/ai/sampler";

/** The project has no Node type definitions; this is all the runner needs. */
declare const process: { argv: string[] };

/**
 * npm run bench -- [--a <team>] [--b <team>] [--boards <n>] [--seed <n>] [--bidding-only] [--json] [--verbose]
 *
 * --bidding-only plays a board only when the two tables reach different contracts:
 * much faster, and right when the teams differ only in how they bid.
 *
 * Teams: "baseline" (today's robots) or "play:<rule>=<true|false>,..." to switch
 * card-play rules. Positive IMPs favour team A.
 */

function args(argv: string[]): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--") continue;
    if (!arg.startsWith("--")) throw new Error(`unexpected argument "${arg}"`);
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) out[key] = true;
    else {
      out[key] = next;
      i++;
    }
  }
  return out;
}

function count(value: string | boolean | undefined, fallback: number, name: string): number {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) throw new Error(`--${name} needs a positive whole number`);
  return parsed;
}

function contractText(result: BoardResult["open"]): string {
  if (!result.contract) return "passed out";
  const c = result.contract;
  const x = c.multiplier === 4 ? "XX" : c.multiplier === 2 ? "X" : "";
  const need = c.level + 6;
  const diff = result.tricks - need;
  return `${c.level}${c.strain}${x} ${c.declarer} ${diff === 0 ? "=" : diff > 0 ? `+${diff}` : diff}`;
}

const opts = args(process.argv.slice(2));
const a = teamFromSpec(typeof opts.a === "string" ? opts.a : "baseline");
const b = teamFromSpec(typeof opts.b === "string" ? opts.b : "baseline");
const boards = count(opts.boards, 1000, "boards");
const seed = count(opts.seed, 1, "seed");

const started = performance.now();
const summary = teamMatch(a, b, {
  boards,
  seed,
  biddingOnly: opts["bidding-only"] === true,
  onBoard: opts.verbose
    ? (r) => {
        if (r.imps !== 0) {
          console.log(
            `board ${r.board}: ${contractText(r.open)} (${r.open.score}) | ${contractText(r.closed)} (${r.closed.score}) → ${r.imps > 0 ? "+" : ""}${r.imps}`,
          );
        }
      }
    : undefined,
});
const seconds = (performance.now() - started) / 1000;

if (opts.json) {
  console.log(JSON.stringify({ ...summary, seconds }, null, 2));
} else {
  const sign = (n: number) => (n > 0 ? `+${n}` : `${n}`);
  console.log(`${summary.a} (A) vs ${summary.b} (B), ${summary.boards} boards, seed ${summary.seed}`);
  console.log(
    `IMPs to A: ${sign(summary.imps)}  (${sign(Number(summary.impsPerBoard.toFixed(3)))} per board, 95% ±${summary.margin95.toFixed(3)})`,
  );
  const verdict =
    Math.abs(summary.impsPerBoard) <= summary.margin95
      ? "no clear difference"
      : summary.impsPerBoard > 0
        ? "A is stronger"
        : "B is stronger";
  console.log(`Verdict: ${verdict}`);
  console.log(`Same contract:      ${summary.sameContract.boards} boards, ${sign(summary.sameContract.imps)} IMPs (play)`);
  console.log(`Different contract: ${summary.differentContract.boards} boards, ${sign(summary.differentContract.imps)} IMPs (mostly bidding)`);
  console.log(`Boards with a swing: ${summary.swings}`);
  console.log(`Thinking time per board: A ${summary.msPerBoard.a.toFixed(2)} ms, B ${summary.msPerBoard.b.toFixed(2)} ms`);
  console.log(`Slowest single decision: A ${summary.slowestMs.a.toFixed(0)} ms, B ${summary.slowestMs.b.toFixed(0)} ms`);
  if (samplerStats.analysed > 0) {
    console.log(`Endgame decisions analysed, both teams: ${samplerStats.analysed}, over budget (rules decided): ${samplerStats.overBudget}`);
  }
  console.log(`Ran in ${seconds.toFixed(1)} s`);
}
