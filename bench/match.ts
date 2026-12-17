import { chooseCall } from "../src/engine/ai/bid";
import { chooseCard, leadHint, PLAY_RULES } from "../src/engine/ai/playCard";
import { chooseCardBySampling, DEFAULT_SAMPLER, type Bidding, type SamplerOptions } from "../src/engine/ai/sampler";
import { applyCall, contractOf, createAuction, turnOf } from "../src/engine/auction";
import { createDeck, dealHands, shuffle, sideOf } from "../src/engine/cards";
import { applyPlay, declarerTrickCount, playerView, startPlay } from "../src/engine/play";
import { scoreContract } from "../src/engine/scoring";
import type { AuctionState, Call, Card, Contract, PlayerView, Seat, Side } from "../src/engine/types";

/**
 * Team-match benchmark for the robots.
 *
 * Every board is played at two tables: team A sits North-South at the first and
 * East-West at the second. When both teams reach the same contract the swing comes
 * from the play; when they differ it comes mostly from the auction. Boards are
 * scored as duplicate, not rubber, so each board stands alone and luck in the cards
 * cancels out.
 */

export interface Team {
  name: string;
  call(seat: Seat, hand: Card[], auction: AuctionState, vul: Record<Side, boolean>): Call;
  /** Decides from the acting player's view only, so no team can see a closed hand. */
  card(view: PlayerView, partnerSuitHint: Suit | null, bidding: Bidding): Card;
}

type Suit = Card["suit"];
type PlayRules = typeof PLAY_RULES;

/** The robots as they play on the table today. */
export const baseline: Team = {
  name: "baseline",
  call: chooseCall,
  card: chooseCard,
};

/** Today's robots with some card-play rules switched, for one decision at a time. */
export function withPlayRules(name: string, overrides: Partial<PlayRules>): Team {
  return {
    name,
    call: chooseCall,
    card(state, hint) {
      const saved = { ...PLAY_RULES };
      Object.assign(PLAY_RULES, overrides);
      try {
        return chooseCard(state, hint);
      } finally {
        Object.assign(PLAY_RULES, saved);
      }
    },
  };
}

/** Today's robots, but the last tricks are played by sampled double-dummy analysis. */
export function sampler(options: Partial<SamplerOptions> = {}, name = "sampler"): Team {
  const settings = { ...DEFAULT_SAMPLER, ...options };
  return {
    name,
    call: chooseCall,
    card: (view, hint, bidding) => chooseCardBySampling(view, hint, settings, bidding),
  };
}

const SAMPLER_KEYS: Record<string, keyof SamplerOptions> = {
  tricks: "endgameTricks",
  worlds: "worlds",
  nodes: "maxNodes",
  candidates: "candidates",
  reads: "playReads",
};

/**
 * A team by name: "baseline"; "play:" followed by comma-separated rule switches,
 * such as "play:smartDiscard=false,secondHandRuff=false"; or "sampler", optionally
 * "sampler:tricks=6,worlds=12,nodes=400000,candidates=300,reads=60"
 * (candidates=0 ignores the bidding and the play; reads=0 ignores the play).
 */
export function teamFromSpec(spec: string): Team {
  if (spec === "baseline") return baseline;
  if (spec === "sampler" || spec.startsWith("sampler:")) {
    const options: Partial<SamplerOptions> = {};
    for (const part of spec.slice(8).split(",").filter(Boolean)) {
      const [key, value] = part.split("=");
      const field = key ? SAMPLER_KEYS[key] : undefined;
      const number = Number(value);
      if (!field) throw new Error(`unknown sampler setting "${key}"; known: ${Object.keys(SAMPLER_KEYS).join(", ")}`);
      const zeroOk = field === "candidates" || field === "playReads";
      if (!Number.isInteger(number) || number < (zeroOk ? 0 : 1)) {
        throw new Error(`sampler setting ${key} needs a whole number${zeroOk ? "" : " above zero"}`);
      }
      options[field] = number;
    }
    return sampler(options, spec);
  }
  if (spec.startsWith("play:")) {
    const overrides: Partial<PlayRules> = {};
    for (const part of spec.slice(5).split(",").filter(Boolean)) {
      const [key, value] = part.split("=");
      if (!key || !(key in PLAY_RULES)) {
        throw new Error(`unknown play rule "${key}"; known: ${Object.keys(PLAY_RULES).join(", ")}`);
      }
      if (value !== "true" && value !== "false") throw new Error(`rule ${key} needs =true or =false`);
      overrides[key as keyof PlayRules] = value === "true";
    }
    return withPlayRules(spec, overrides);
  }
  throw new Error(`unknown team "${spec}": use baseline, play:<rule>=<true|false>,... or sampler[:tricks=,worlds=,nodes=]`);
}

const SEAT_ORDER: Seat[] = ["N", "E", "S", "W"];

/** Standard duplicate rotation: dealer and vulnerability repeat every sixteen boards. */
export function boardConditions(board: number): { dealer: Seat; vul: Record<Side, boolean> } {
  const dealer = SEAT_ORDER[(board - 1) % 4]!;
  const pattern = ["none", "NS", "EW", "all", "NS", "EW", "all", "none", "EW", "all", "none", "NS", "all", "none", "NS", "EW"][
    (board - 1) % 16
  ]!;
  return {
    dealer,
    vul: { NS: pattern === "NS" || pattern === "all", EW: pattern === "EW" || pattern === "all" },
  };
}

export function boardHands(seed: number, board: number, dealer: Seat): Record<Seat, Card[]> {
  return dealHands(shuffle(createDeck(), seed * 100_003 + board * 7_919), dealer);
}

/** Duplicate score from North-South's point of view. */
export function duplicateScore(contract: Contract | null, tricks: number, vul: Record<Side, boolean>): number {
  if (!contract) return 0;
  const result = scoreContract({ contract, tricksWonByDeclarer: tricks, vulnerable: vul });
  const side = sideOf(contract.declarer);
  const other: Side = side === "NS" ? "EW" : "NS";
  let declarerScore = result.below[side] + result.above[side] - result.above[other];
  if (result.made) {
    if (result.below[side] >= 100) declarerScore += vul[side] ? 500 : 300;
    else declarerScore += 50;
  }
  return side === "NS" ? declarerScore : -declarerScore;
}

const IMP_STEPS = [20, 50, 90, 130, 170, 220, 270, 320, 370, 430, 500, 600, 750, 900, 1100, 1300, 1500, 1750, 2000, 2250, 2500, 3000, 3500, 4000];

export function imps(difference: number): number {
  const size = Math.abs(difference);
  let value = 0;
  while (value < IMP_STEPS.length && size >= IMP_STEPS[value]!) value += 1;
  return difference < 0 ? -value : value;
}

export interface TableResult {
  contract: Contract | null;
  tricks: number;
  /** North-South duplicate score. */
  score: number;
  /** Milliseconds each team spent deciding at this table. */
  ms: { ns: number; ew: number };
  /** The slowest single decision by each team at this table, in milliseconds. */
  slowest: { ns: number; ew: number };
}

/** Play one board with one team North-South and the other East-West. */
export function playTable(hands: Record<Seat, Card[]>, dealer: Seat, vul: Record<Side, boolean>, ns: Team, ew: Team): TableResult {
  const ms = { ns: 0, ew: 0 };
  const slowest = { ns: 0, ew: 0 };
  const teamOf = (seat: Seat) => (sideOf(seat) === "NS" ? ns : ew);
  const clock = <T>(seat: Seat, decide: () => T): T => {
    const start = performance.now();
    const value = decide();
    const took = performance.now() - start;
    const side = sideOf(seat) === "NS" ? "ns" : "ew";
    ms[side] += took;
    slowest[side] = Math.max(slowest[side], took);
    return value;
  };

  let auction = createAuction(dealer);
  for (let guard = 0; !auction.finished; guard++) {
    if (guard > 80) throw new Error("auction did not finish");
    const seat = turnOf(auction);
    auction = applyCall(auction, clock(seat, () => teamOf(seat).call(seat, hands[seat], auction, vul)));
  }
  const contract = contractOf(auction);
  if (!contract) return { contract: null, tricks: 0, score: 0, ms, slowest };

  let play = startPlay(contract, hands);
  const hint = leadHint(auction, play.openingLeader);
  const bidding: Bidding = { auction, vul };
  for (let guard = 0; !play.finished; guard++) {
    if (guard > 60) throw new Error("play did not finish");
    const seat = play.turn;
    const opening = play.tricks.length === 0 && play.currentTrick.length === 0;
    const view = playerView(play);
    play = applyPlay(play, clock(seat, () => teamOf(seat).card(view, opening ? hint : null, bidding)));
  }
  const tricks = declarerTrickCount(play);
  return { contract, tricks, score: duplicateScore(contract, tricks, vul), ms, slowest };
}

export interface BoardResult {
  board: number;
  /** Team A North-South. */
  open: TableResult;
  /** Team A East-West. */
  closed: TableResult;
  /** IMPs to team A. */
  imps: number;
  sameContract: boolean;
}

function sameContract(a: Contract | null, b: Contract | null): boolean {
  if (!a || !b) return a === b;
  return a.level === b.level && a.strain === b.strain && a.declarer === b.declarer && a.multiplier === b.multiplier;
}

export function playBoard(seed: number, board: number, a: Team, b: Team): BoardResult {
  const { dealer, vul } = boardConditions(board);
  const hands = boardHands(seed, board, dealer);
  const open = playTable(hands, dealer, vul, a, b);
  const closed = playTable(hands, dealer, vul, b, a);
  return {
    board,
    open,
    closed,
    imps: imps(open.score - closed.score),
    sameContract: sameContract(open.contract, closed.contract),
  };
}

export interface MatchSummary {
  a: string;
  b: string;
  seed: number;
  boards: number;
  /** IMPs to team A, net of team B. */
  imps: number;
  impsPerBoard: number;
  /** Half-width of a 95% confidence interval on IMPs per board. */
  margin95: number;
  /** Boards where both tables reached the same contract, and the IMPs they produced: the play. */
  sameContract: { boards: number; imps: number };
  /** Boards with different contracts: mostly the auction. */
  differentContract: { boards: number; imps: number };
  /** Boards that produced any swing at all. */
  swings: number;
  /** Mean decision time per board for each team, in milliseconds. */
  msPerBoard: { a: number; b: number };
  /** The slowest single decision by each team, in milliseconds. */
  slowestMs: { a: number; b: number };
}

export function teamMatch(a: Team, b: Team, options: { boards: number; seed: number; onBoard?: (result: BoardResult) => void }): MatchSummary {
  let total = 0;
  let sumSquares = 0;
  let swings = 0;
  const same = { boards: 0, imps: 0 };
  const different = { boards: 0, imps: 0 };
  const ms = { a: 0, b: 0 };
  const slowest = { a: 0, b: 0 };
  for (let board = 1; board <= options.boards; board++) {
    const result = playBoard(options.seed, board, a, b);
    options.onBoard?.(result);
    total += result.imps;
    sumSquares += result.imps * result.imps;
    if (result.imps !== 0) swings += 1;
    const bucket = result.sameContract ? same : different;
    bucket.boards += 1;
    bucket.imps += result.imps;
    ms.a += result.open.ms.ns + result.closed.ms.ew;
    ms.b += result.open.ms.ew + result.closed.ms.ns;
    slowest.a = Math.max(slowest.a, result.open.slowest.ns, result.closed.slowest.ew);
    slowest.b = Math.max(slowest.b, result.open.slowest.ew, result.closed.slowest.ns);
  }
  const n = options.boards;
  const mean = total / n;
  const variance = n > 1 ? (sumSquares - n * mean * mean) / (n - 1) : 0;
  return {
    a: a.name,
    b: b.name,
    seed: options.seed,
    boards: n,
    imps: total,
    impsPerBoard: mean,
    margin95: n > 1 ? (1.96 * Math.sqrt(Math.max(variance, 0))) / Math.sqrt(n) : 0,
    sameContract: same,
    differentContract: different,
    swings,
    msPerBoard: { a: ms.a / n, b: ms.b / n },
    slowestMs: slowest,
  };
}
