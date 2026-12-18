import { BID_RULES, chooseCall } from "../src/engine/ai/bid";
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

type BidRules = typeof BID_RULES;

/** Run one decision with some rule switches changed, and put them back after. */
function withRules<T>(play: Partial<PlayRules>, bidding: Partial<BidRules>, decide: () => T): T {
  const savedPlay = { ...PLAY_RULES };
  const savedBid = { ...BID_RULES };
  Object.assign(PLAY_RULES, play);
  Object.assign(BID_RULES, bidding);
  try {
    return decide();
  } finally {
    Object.assign(PLAY_RULES, savedPlay);
    Object.assign(BID_RULES, savedBid);
  }
}

/** Today's robots with some card-play rules switched, for one decision at a time. */
export function withPlayRules(name: string, overrides: Partial<PlayRules>): Team {
  return teamFromParts(name, null, overrides, {});
}

/** Today's robots, but the last tricks are played by sampled double-dummy analysis. */
export function sampler(options: Partial<SamplerOptions> = {}, name = "sampler"): Team {
  return teamFromParts(name, options, {}, {});
}

function teamFromParts(
  name: string,
  samplerOptions: Partial<SamplerOptions> | null,
  play: Partial<PlayRules>,
  bidding: Partial<BidRules>,
): Team {
  const settings = samplerOptions ? { ...DEFAULT_SAMPLER, ...samplerOptions } : null;
  return {
    name,
    // Bidding switches also hold while choosing a card: the endgame player replays the
    // auction with the bidding rules to judge where the unseen cards lie.
    call: (seat, hand, auction, vul) => withRules(play, bidding, () => chooseCall(seat, hand, auction, vul)),
    card: (view, hint, bidding2) =>
      withRules(play, bidding, () => (settings ? chooseCardBySampling(view, hint, settings, bidding2) : chooseCard(view, hint))),
  };
}

const SAMPLER_KEYS: Record<string, keyof SamplerOptions> = {
  tricks: "endgameTricks",
  worlds: "worlds",
  nodes: "maxNodes",
  candidates: "candidates",
  reads: "playReads",
  ms: "maxMs",
};

function switches<T extends Record<string, boolean>>(text: string, known: T, kind: string): Partial<T> {
  const out: Partial<Record<string, boolean>> = {};
  for (const part of text.split(",").filter(Boolean)) {
    const [key, value] = part.split("=");
    if (!key || !(key in known)) throw new Error(`unknown ${kind} rule "${key}"; known: ${Object.keys(known).join(", ")}`);
    if (value !== "true" && value !== "false") throw new Error(`rule ${key} needs =true or =false`);
    out[key] = value === "true";
  }
  return out as Partial<T>;
}

/**
 * A team by name, as parts joined by "/":
 * - "baseline" (or "rules"): cards chosen by the rules alone;
 * - "sampler", optionally "sampler:tricks=10,worlds=12,nodes=6000000,candidates=300,reads=60,ms=350",
 *   for the endgame player (candidates=0 ignores the bidding and the play; reads=0 the play);
 * - "play:smartDiscard=false,..." to switch card-play rules;
 * - "bid:balancing=false,..." to switch bidding rules.
 * For example "sampler/bid:slams=false". With no card part, the rules play the cards.
 */
export function teamFromSpec(spec: string): Team {
  let samplerOptions: Partial<SamplerOptions> | null = null;
  let play: Partial<PlayRules> = {};
  let bidding: Partial<BidRules> = {};
  for (const part of spec.split("/")) {
    if (part === "baseline" || part === "rules") continue;
    if (part === "sampler" || part.startsWith("sampler:")) {
      samplerOptions = {};
      for (const setting of part.slice(8).split(",").filter(Boolean)) {
        const [key, value] = setting.split("=");
        const field = key ? SAMPLER_KEYS[key] : undefined;
        const number = Number(value);
        if (!field) throw new Error(`unknown sampler setting "${key}"; known: ${Object.keys(SAMPLER_KEYS).join(", ")}`);
        const zeroOk = field === "candidates" || field === "playReads";
        if (!Number.isInteger(number) || number < (zeroOk ? 0 : 1)) {
          throw new Error(`sampler setting ${key} needs a whole number${zeroOk ? "" : " above zero"}`);
        }
        samplerOptions[field] = number;
      }
    } else if (part.startsWith("play:")) play = switches(part.slice(5), PLAY_RULES, "play");
    else if (part.startsWith("bid:")) bidding = switches(part.slice(4), BID_RULES, "bid");
    else throw new Error(`unknown team "${spec}": use baseline, sampler[:...], play:<rule>=<true|false>,... or bid:<rule>=<true|false>,..., joined by /`);
  }
  if (spec === "baseline") return baseline;
  return teamFromParts(spec, samplerOptions, play, bidding);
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

/** The contract one table reaches, without playing it. */
export function bidTable(hands: Record<Seat, Card[]>, dealer: Seat, vul: Record<Side, boolean>, ns: Team, ew: Team): Contract | null {
  let auction = createAuction(dealer);
  for (let guard = 0; !auction.finished; guard++) {
    if (guard > 80) throw new Error("auction did not finish");
    const seat = turnOf(auction);
    const team = sideOf(seat) === "NS" ? ns : ew;
    auction = applyCall(auction, team.call(seat, hands[seat], auction, vul));
  }
  return contractOf(auction);
}

/**
 * Play one board at both tables. With biddingOnly, both auctions come first, and a
 * board where both tables reach the same contract is scored as no swing without
 * playing it: right when the teams differ only in their bidding.
 */
export function playBoard(seed: number, board: number, a: Team, b: Team, biddingOnly = false): BoardResult {
  const { dealer, vul } = boardConditions(board);
  const hands = boardHands(seed, board, dealer);
  if (biddingOnly) {
    const first = bidTable(hands, dealer, vul, a, b);
    if (sameContract(first, bidTable(hands, dealer, vul, b, a))) {
      const unplayed: TableResult = { contract: first, tricks: 0, score: 0, ms: { ns: 0, ew: 0 }, slowest: { ns: 0, ew: 0 } };
      return { board, open: unplayed, closed: unplayed, imps: 0, sameContract: true };
    }
  }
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

export function teamMatch(
  a: Team,
  b: Team,
  options: { boards: number; seed: number; biddingOnly?: boolean; onBoard?: (result: BoardResult) => void },
): MatchSummary {
  let total = 0;
  let sumSquares = 0;
  let swings = 0;
  const same = { boards: 0, imps: 0 };
  const different = { boards: 0, imps: 0 };
  const ms = { a: 0, b: 0 };
  const slowest = { a: 0, b: 0 };
  for (let board = 1; board <= options.boards; board++) {
    const result = playBoard(options.seed, board, a, b, options.biddingOnly ?? false);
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
