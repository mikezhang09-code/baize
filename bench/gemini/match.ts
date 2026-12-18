import { chooseCall } from "../../src/engine/ai/bid";
import { chooseCard } from "../../src/engine/ai/playCard";
import { Solver } from "../../src/engine/ai/solver";
import { applyCall, contractOf, createAuction, describeCall, legalCalls, turnOf } from "../../src/engine/auction";
import { formatRank, leftOf, partnerOf, sideOf, SUIT_GLYPH } from "../../src/engine/cards";
import { evaluate } from "../../src/engine/ai/evaluate";
import type { AuctionState, Call, Card, Contract, Seat, Side, Suit } from "../../src/engine/types";
import { boardConditions, boardHands, duplicateScore, imps, playTable, type Team } from "../match";

/**
 * Experiment only: does Google's Gemini Decision model bid better than the robots?
 *
 * Each board is played twice. At the open table Gemini bids for North-South and the
 * robots for East-West; at the closed table the seats swap. All cards are played by
 * the robots, so any swing comes from the auction. Boards where both tables reach the
 * same contract score 0 without being played.
 *
 * The API key is read from GEMINI_API_KEY and never printed. Nothing here is used by
 * the game.
 */

declare const process: { env: Record<string, string | undefined>; argv: string[]; exitCode?: number };
// @ts-ignore: the project has no Node type definitions
const fs: any = await import("node:fs");
const config = JSON.parse(fs.readFileSync(new URL("./config.json", import.meta.url), "utf8"));
const NOISE = process.argv.includes("--dry-noise"); // test only: robots with some random calls
const DRY = NOISE || process.argv.includes("--dry"); // no API: Gemini replaced by the robots, to test the harness
const KEY = process.env.GEMINI_API_KEY ?? "";
const API = "https://generativelanguage.googleapis.com/v1beta";
const PRICE_PER_TOKEN = 0.1 / 1_000_000;

if (!DRY && !KEY) throw new Error("GEMINI_API_KEY is not set");

// ---------- text for the model ----------

const SEAT_NAME: Record<Seat, string> = { N: "North", E: "East", S: "South", W: "West" };

function handText(hand: Card[]): string {
  const parts: string[] = [];
  for (const suit of ["S", "H", "D", "C"] as Suit[]) {
    const ranks = hand.filter((c) => c.suit === suit).sort((a, b) => b.rank - a.rank).map((c) => formatRank(c.rank));
    parts.push(`${SUIT_GLYPH[suit]} ${ranks.join(" ") || "void"} (${ranks.length})`);
  }
  return parts.join(", ");
}

function callKey(call: Call): string {
  if (call.type === "pass") return "Pass";
  if (call.type === "double") return "X";
  if (call.type === "redouble") return "XX";
  return `${call.level}${call.strain}`;
}

const STRAIN_WORD = { C: "clubs", D: "diamonds", H: "hearts", S: "spades", NT: "no trump" } as const;
function callWords(call: Call): string {
  if (call.type === "pass") return "Pass";
  if (call.type === "double") return "Double";
  if (call.type === "redouble") return "Redouble";
  return `Bid ${call.level} ${STRAIN_WORD[call.strain]} (${describeCall(call)})`;
}

function prompt(seat: Seat, hand: Card[], auction: AuctionState, vul: Record<Side, boolean>): string {
  const ours = sideOf(seat);
  const theirs: Side = ours === "NS" ? "EW" : "NS";
  const vulWord = (side: Side) => (vul[side] ? "vulnerable" : "not vulnerable");
  const lines = auction.calls.map((entry) => `${SEAT_NAME[entry.seat]}: ${describeCall(entry.call)}`);
  const ev = evaluate(hand);
  return [
    "You are an expert contract bridge player. Choose your next call in the auction.",
    "Both partnerships play Standard American Yellow Card (SAYC): 5-card majors, 1NT 15-17, strong artificial 2♣,",
    "weak two-bids in ♦ ♥ ♠, Stayman and Jacoby transfers over 1NT, takeout doubles, Blackwood for aces.",
    "Scoring is duplicate bridge with IMPs.",
    "",
    `You are ${SEAT_NAME[seat]}. Your partner is ${SEAT_NAME[partnerOf(seat)]}. The dealer was ${SEAT_NAME[auction.dealer]}.`,
    `Your side is ${vulWord(ours)}; the opponents are ${vulWord(theirs)}.`,
    `Your hand: ${handText(hand)}. High-card points: ${ev.hcp}.`,
    "",
    lines.length ? `Auction so far, in order:\n${lines.join("\n")}` : "No calls have been made yet: you make the first call.",
    `${SEAT_NAME[seat]} (you): ?`,
  ].join("\n");
}

// ---------- the API ----------

interface Usage {
  requests: number;
  inputTokens: number;
  latencies: number[];
  retries: number;
}
const usage: Usage = { requests: 0, inputTokens: 0, latencies: [], retries: 0 };
let model: string = config.model;
let usageFieldsSeen: string[] = [];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function decide(input: string, criteria: Record<string, string>): Promise<{ choice: string; probabilities: Record<string, number> }> {
  const body = JSON.stringify({
    model,
    input,
    questions: { call: { type: "choice", instructions: "Which call should you make now? Pick the single best call.", criteria } },
  });
  for (let attempt = 0; ; attempt++) {
    const started = performance.now();
    const response = await fetch(`${API}/decisions`, {
      method: "POST",
      headers: { "x-goog-api-key": KEY, "Content-Type": "application/json" },
      body,
    });
    const took = performance.now() - started;
    if (response.status === 429 || response.status >= 500) {
      if (attempt >= 6) throw new ApiError(response.status, `gave up after ${attempt + 1} tries: ${(await response.text()).slice(0, 300)}`);
      usage.retries += 1;
      const after = Number(response.headers.get("retry-after"));
      await sleep(Number.isFinite(after) && after > 0 ? after * 1000 : 2000 * 2 ** attempt);
      continue;
    }
    const text = await response.text();
    if (!response.ok) throw new ApiError(response.status, text.slice(0, 500));
    const data = JSON.parse(text);
    usage.requests += 1;
    usage.latencies.push(took);
    const u = data.usage ?? {};
    usageFieldsSeen = Object.keys(u);
    usage.inputTokens += Number(u.total_input_tokens ?? u.input_tokens ?? u.totalInputTokens ?? u.inputTokens ?? 0);
    const answer = data.answers?.call;
    if (!answer || typeof answer.choice !== "string") throw new ApiError(0, `unexpected response: ${text.slice(0, 300)}`);
    return { choice: answer.choice, probabilities: answer.probabilities ?? {} };
  }
}

async function listDecisionModels(): Promise<string[] | string> {
  try {
    const response = await fetch(`${API}/models?pageSize=1000`, { headers: { "x-goog-api-key": KEY } });
    if (!response.ok) return `model list refused (${response.status})`;
    const data = await response.json();
    return (data.models ?? []).map((m: { name: string }) => m.name).filter((n: string) => n.includes("decision"));
  } catch (error) {
    return `model list failed: ${String(error).slice(0, 200)}`;
  }
}

// ---------- one auction with Gemini on one side ----------

interface Decision {
  seat: Seat;
  index: number;
  gemini: string;
  robot: string;
  confidence: number;
}

async function geminiAuction(
  hands: Record<Seat, Card[]>,
  dealer: Seat,
  vul: Record<Side, boolean>,
  geminiSide: Side,
  decisions: Decision[],
): Promise<AuctionState> {
  let auction = createAuction(dealer);
  for (let guard = 0; !auction.finished; guard++) {
    if (guard > 80) throw new Error("auction did not finish");
    const seat = turnOf(auction);
    const robot = chooseCall(seat, hands[seat], auction, vul);
    let call = robot;
    if (sideOf(seat) === geminiSide) {
      const legal = legalCalls(auction);
      const criteria: Record<string, string> = {};
      for (const c of legal) criteria[callKey(c)] = callWords(c);
      let picked: string;
      let confidence = 1;
      if (DRY) picked = NOISE && Math.random() < 0.2 ? callKey(legal[Math.floor(Math.random() * Math.min(4, legal.length))]!) : callKey(robot);
      else {
        const result = await decide(prompt(seat, hands[seat], auction, vul), criteria);
        picked = result.choice;
        confidence = result.probabilities[picked] ?? 0;
      }
      const found = legal.find((c) => callKey(c) === picked);
      if (!found) throw new Error(`model picked "${picked}", not a legal call`);
      call = found;
      decisions.push({ seat, index: auction.calls.length, gemini: picked, robot: callKey(robot), confidence });
    }
    auction = applyCall(auction, call);
  }
  return auction;
}

/** A team that replays a finished auction call by call and plays cards like the robots. */
function replay(auction: AuctionState): Team {
  return {
    name: "replay",
    call: (_seat, _hand, state) => auction.calls[state.calls.length]!.call,
    card: chooseCard,
  };
}

function sameContract(a: Contract | null, b: Contract | null): boolean {
  if (!a || !b) return a === b;
  return a.level === b.level && a.strain === b.strain && a.declarer === b.declarer && a.multiplier === b.multiplier;
}

function contractText(c: Contract | null): string {
  if (!c) return "passed out";
  return `${c.level}${c.strain}${c.multiplier === 4 ? "XX" : c.multiplier === 2 ? "X" : ""} by ${c.declarer}`;
}

const ddCache = new Map<string, number | null>();
function doubleDummyTricks(hands: Record<Seat, Card[]>, contract: Contract): number | null {
  const leader = leftOf(contract.declarer);
  const key = `${contract.strain}-${leader}`;
  if (ddCache.has(key)) return ddCache.get(key)!;
  const solver = new Solver({ hands, trump: contract.strain === "NT" ? null : contract.strain, turn: leader, currentTrick: [] });
  const ns = solver.solve(60_000_000, performance.now() + 20_000);
  const tricks = ns === null ? null : sideOf(contract.declarer) === "NS" ? ns : 13 - ns;
  ddCache.set(key, tricks);
  return tricks;
}

// ---------- the match ----------

interface BoardOut {
  board: number;
  dealer: Seat;
  vul: string;
  open: { contract: string; tricks: number; score: number; auction: string };
  closed: { contract: string; tricks: number; score: number; auction: string };
  imps: number;
  ddImps: number | null;
  sameContract: boolean;
  decisions: Decision[];
  error?: string;
}

const auctionText = (a: AuctionState) => a.calls.map((e) => `${e.seat}:${callKey(e.call)}`).join(" ");

async function playOne(board: number): Promise<BoardOut> {
  const { dealer, vul } = boardConditions(board);
  const hands = boardHands(config.seed, board, dealer);
  const decisions: Decision[] = [];
  const openAuction = await geminiAuction(hands, dealer, vul, "NS", decisions); // Gemini N-S
  const closedAuction = await geminiAuction(hands, dealer, vul, "EW", decisions); // Gemini E-W
  const oc = contractOf(openAuction);
  const cc = contractOf(closedAuction);
  const same = sameContract(oc, cc);
  let open = { contract: oc, tricks: 0, score: 0 };
  let closed = { contract: cc, tricks: 0, score: 0 };
  let swing = 0;
  let ddSwing: number | null = 0;
  if (!same) {
    const o = playTable(hands, dealer, vul, replay(openAuction), replay(openAuction));
    const c = playTable(hands, dealer, vul, replay(closedAuction), replay(closedAuction));
    open = { contract: o.contract, tricks: o.tricks, score: o.score };
    closed = { contract: c.contract, tricks: c.tricks, score: c.score };
    // Gemini is N-S at the open table and E-W at the closed one, so N-S score difference is Gemini's gain.
    swing = imps(o.score - c.score);
    if (config.doubleDummy) {
      const od = oc ? doubleDummyTricks(hands, oc) : 0;
      const cd = cc ? doubleDummyTricks(hands, cc) : 0;
      ddSwing = od === null || cd === null ? null : imps(duplicateScore(oc, od, vul) - duplicateScore(cc, cd, vul));
    }
  }
  return {
    board,
    dealer,
    vul: vul.NS && vul.EW ? "all" : vul.NS ? "NS" : vul.EW ? "EW" : "none",
    open: { contract: contractText(open.contract), tricks: open.tricks, score: open.score, auction: auctionText(openAuction) },
    closed: { contract: contractText(closed.contract), tricks: closed.tricks, score: closed.score, auction: auctionText(closedAuction) },
    imps: swing,
    ddImps: ddSwing,
    sameContract: same,
    decisions,
  };
}

async function main() {
  const started = Date.now();
  const report: Record<string, unknown> = { startedAt: new Date().toISOString(), dry: DRY, config };
  if (!DRY) {
    report.decisionModelsListed = await listDecisionModels();
    // Probe the configured model with a trivial question; fall back if this key can't call it.
    const probe = async () => decide("Test: is the sky blue on a clear day?", { yes: "", no: "" });
    try {
      await probe();
    } catch (error) {
      const e = error as ApiError;
      report.probeError = { model, status: e.status, message: String(e.message).slice(0, 300) };
      if (config.fallbackModel && e.status >= 400 && e.status < 500 && e.status !== 429) {
        model = config.fallbackModel;
        await probe();
      } else throw error;
    }
  }
  report.modelUsed = DRY ? "dry run (robots)" : model;

  const boards: BoardOut[] = [];
  let next = 1;
  let stopped: string | null = null;
  const worker = async () => {
    while (!stopped && next <= config.boards) {
      const board = next++;
      try {
        boards.push(await playOne(board));
      } catch (error) {
        const e = error as ApiError;
        if (e instanceof ApiError) stopped = `board ${board}: API ${e.status} ${e.message.slice(0, 300)}`;
        else stopped = `board ${board}: ${String(error).slice(0, 300)}`;
      }
      if (usage.inputTokens * PRICE_PER_TOKEN > config.maxCostUsd) stopped = `cost cap of $${config.maxCostUsd} reached`;
    }
  };
  await Promise.all(Array.from({ length: config.concurrency }, worker));
  boards.sort((a, b) => a.board - b.board);

  const n = boards.length;
  const total = boards.reduce((s, b) => s + b.imps, 0);
  const mean = n ? total / n : 0;
  const variance = n > 1 ? boards.reduce((s, b) => s + (b.imps - mean) ** 2, 0) / (n - 1) : 0;
  const ddBoards = boards.filter((b) => b.ddImps !== null);
  const decisions = boards.flatMap((b) => b.decisions);
  const lat = [...usage.latencies].sort((a, b) => a - b);
  const pct = (p: number) => (lat.length ? Math.round(lat[Math.min(lat.length - 1, Math.floor(p * lat.length))]!) : null);
  Object.assign(report, {
    finishedAt: new Date().toISOString(),
    seconds: Math.round((Date.now() - started) / 1000),
    stopped,
    boardsPlayed: n,
    imps: total,
    impsPerBoard: Number(mean.toFixed(3)),
    margin95PerBoard: n > 1 ? Number(((1.96 * Math.sqrt(variance)) / Math.sqrt(n)).toFixed(3)) : null,
    boardsWithDifferentContract: boards.filter((b) => !b.sameContract).length,
    doubleDummyImps: ddBoards.reduce((s, b) => s + (b.ddImps ?? 0), 0),
    doubleDummyBoards: ddBoards.length,
    geminiCalls: decisions.length,
    agreementWithRobots: decisions.length ? Number((decisions.filter((d) => d.gemini === d.robot).length / decisions.length).toFixed(3)) : null,
    meanConfidence: decisions.length ? Number((decisions.reduce((s, d) => s + d.confidence, 0) / decisions.length).toFixed(3)) : null,
    api: {
      requests: usage.requests,
      retries: usage.retries,
      inputTokens: usage.inputTokens,
      usageFieldsSeen,
      estimatedCostUsd: Number((usage.inputTokens * PRICE_PER_TOKEN).toFixed(4)),
      latencyMs: { p50: pct(0.5), p90: pct(0.9), max: lat.length ? Math.round(lat[lat.length - 1]!) : null },
    },
  });
  const outDir = new URL("./results/", import.meta.url);
  fs.mkdirSync(outDir, { recursive: true });
  const stamp = `${DRY ? "dry" : model}-${config.boards}b-seed${config.seed}`;
  fs.writeFileSync(new URL(`${stamp}.json`, outDir), JSON.stringify({ summary: report, boards }, null, 1));
  console.log(JSON.stringify(report, null, 1));
  if (stopped) process.exitCode = 1;
}

await main();
