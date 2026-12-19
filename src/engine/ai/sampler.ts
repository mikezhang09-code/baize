import { callsEqual } from "../auction";
import { cardKey, createDeck, mulberry32, sideOf } from "../cards";
import { applyPlay, legalPlays, playerView, startPlay } from "../play";
import { SEATS, type AuctionState, type Card, type PlayerView, type Seat, type Side, type Suit } from "../types";
import { chooseCall } from "./bid";
import { chooseCard, chooseCardWithReason, leadHint, type PlayReason } from "./playCard";
import { Solver } from "./solver";

/**
 * Card play by sampled double-dummy analysis, for the last ten tricks of a deal.
 *
 * The hidden cards are dealt at random many times, consistent with what this
 * player has seen: cards played, hands in view, and suits a player has shown out
 * of. Each layout is solved exactly, and the card that makes (or defeats) the
 * contract in the most layouts wins, with tricks as the tie-break. If the node or time
 * budget runs out, the layouts solved so far decide, as long as there are a few.
 * Earlier in the deal, or with too few layouts solved, the rule-based robot decides.
 *
 * Given the auction, layouts are checked against it: a hidden hand that would not
 * have made its player's calls under the robots' own bidding counts for less.
 * The layouts that fit the bidding best are then checked against the cards each
 * hidden player chose in the tricks the rules decided, the same way.
 */

export interface SamplerOptions {
  /** Use the solver once this many tricks or fewer remain (counting the one under way). */
  endgameTricks: number;
  /** Hidden layouts to solve for each decision. */
  worlds: number;
  /** Solver node budget for one decision, across all layouts. */
  maxNodes: number;
  /**
   * Candidate layouts to deal and check against the auction before choosing which to
   * solve. 0 ignores the bidding and solves the first layouts dealt.
   */
  candidates: number;
  /**
   * How many of the candidates that fit the bidding best to check against the cards
   * played so far. 0 ignores the play.
   */
  playReads: number;
  /**
   * Optional wall-clock limit for one decision, in milliseconds. Layouts are solved
   * until it passes (but at least MIN_LAYOUTS of them), and a solve still running at
   * twice the limit is abandoned. Leave it out for repeatable results.
   */
  maxMs?: number;
}

export const DEFAULT_SAMPLER: SamplerOptions = {
  endgameTricks: 10,
  worlds: 12,
  maxNodes: 6_000_000,
  candidates: 300,
  playReads: 60,
};

/** Fewest solved layouts worth deciding from when the budget runs out; below it, the rules decide. */
const MIN_LAYOUTS = 4;

/** The auction, which every player heard, and the vulnerability it was bid at. */
export interface Bidding {
  auction: AuctionState;
  vul: Record<Side, boolean>;
}

/**
 * How much a layout counts for each call, or card, a hidden player would not have
 * chosen with it.
 * Not zero: the human at South, and robots in auctions the system does not cover,
 * make calls the rules would not, and those layouts must stay possible.
 */
const MISMATCH_WEIGHT = 0.2;

/** Running counts of endgame decisions and of those the rules took over, for the benchmark. */
export const samplerStats = { analysed: 0, overBudget: 0 };

export function chooseCardBySampling(
  view: PlayerView,
  partnerSuitHint: Suit | null = null,
  options: SamplerOptions = DEFAULT_SAMPLER,
  bidding: Bidding | null = null,
): Card {
  return analyseCard(view, partnerSuitHint, options, bidding).card;
}

/** How one legal card fared across the layouts solved. */
export interface CardOutcome {
  card: Card;
  /** Weighted share of layouts in which the viewer's side reaches its goal: making, or defeating, the contract. */
  success: number;
  /** Weighted average of the tricks the viewer's side takes from here on. */
  tricks: number;
}

/** The card chosen, and why: forced, the rules, or analysis of sampled layouts. */
export interface CardAnalysis {
  card: Card;
  source: "forced" | "rules" | "analysis";
  /** Why the card was chosen, for the "Why?" note: the rule's reason, or "analysis". */
  reason: PlayReason;
  /** The analysis picked it, but another card came close. */
  closeCall: boolean;
  /** Layouts solved; 0 unless the analysis decided. */
  layouts: number;
  /** Every legal card's result, best first; empty unless the analysis decided. */
  outcomes: CardOutcome[];
}

/** The same decision as chooseCardBySampling, with the evidence behind it. */
export function analyseCard(
  view: PlayerView,
  partnerSuitHint: Suit | null = null,
  options: SamplerOptions = DEFAULT_SAMPLER,
  bidding: Bidding | null = null,
): CardAnalysis {
  const started = performance.now();
  const fallback = (): CardAnalysis => {
    const { card, reason } = chooseCardWithReason(view, partnerSuitHint);
    return { card, source: "rules", reason, closeCall: false, layouts: 0, outcomes: [] };
  };
  const legal = legalPlays(view);
  if (legal.length === 1) return { card: legal[0]!, source: "forced", reason: "forced", closeCall: false, layouts: 0, outcomes: [] };
  const remaining = 13 - view.tricks.length;
  if (remaining > options.endgameTricks || !view.dummyVisible) return fallback();

  const hidden = SEATS.filter((seat) => !view.hands[seat]);
  if (hidden.length !== 2) return fallback();

  const declarerSide = sideOf(view.contract.declarer);
  const mySide = sideOf(view.viewer);
  const need = view.contract.level + 6;
  const won = SEATS.filter((seat) => sideOf(seat) === declarerSide).reduce((sum, seat) => sum + view.tricksWon[seat], 0);

  const rng = mulberry32(seedFor(view));
  const layouts = chooseLayouts(view, hidden, rng, options, bidding);
  if (layouts.length === 0) return fallback();

  samplerStats.analysed += 1;
  const made = new Map<string, number>();
  const tricks = new Map<string, number>();
  let budget = options.maxNodes;
  let total = 0;
  let solved = 0;
  const hardStop = options.maxMs === undefined ? Infinity : started + 2 * options.maxMs;
  for (const { hands, weight } of layouts) {
    if (options.maxMs !== undefined && solved >= MIN_LAYOUTS && performance.now() - started > options.maxMs) break;
    const solver = new Solver({ hands, trump: view.trump, turn: view.turn, currentTrick: view.currentTrick });
    const each = solver.solveEach(budget, hardStop);
    if (!each) break;
    budget -= solver.searched;
    solved += 1;
    total += weight;
    for (const card of legal) {
      const key = cardKey(card);
      const ns = each.get(key)!;
      const ours = declarerSide === "NS" ? ns : remaining - ns;
      if (won + ours >= need) made.set(key, (made.get(key) ?? 0) + weight);
      const mine = mySide === declarerSide ? ours : remaining - ours;
      tricks.set(key, (tricks.get(key) ?? 0) + weight * mine);
    }
  }

  if (solved < MIN_LAYOUTS) {
    samplerStats.overBudget += 1;
    return fallback();
  }

  // Making (or defeating) the contract comes first; tricks only break ties.
  const score = (card: Card) => {
    const key = cardKey(card);
    const makes = (made.get(key) ?? 0) / total;
    const success = mySide === declarerSide ? makes : 1 - makes;
    return success * 1000 + (tricks.get(key) ?? 0) / total;
  };
  const best = Math.max(...legal.map(score));
  const top = legal.filter((card) => score(card) > best - 1e-9);
  const outcomes = legal
    .map((card) => {
      const key = cardKey(card);
      const makes = (made.get(key) ?? 0) / total;
      return { card, success: mySide === declarerSide ? makes : 1 - makes, tricks: (tricks.get(key) ?? 0) / total };
    })
    .sort((a, b) => b.success - a.success || b.tricks - a.tricks);
  const decided = (card: Card, reason: PlayReason): CardAnalysis => ({
    card,
    source: "analysis",
    reason,
    closeCall: reason === "analysis" && isClose(card, outcomes),
    layouts: solved,
    outcomes,
  });
  if (top.length === 1) return decided(top[0]!, "analysis");
  // Equal on every layout: let the rules choose among them, so the style stays familiar.
  const rule = fallback();
  const ruled = top.find((card) => card.suit === rule.card.suit && card.rank === rule.card.rank);
  return ruled ? decided(ruled, rule.reason) : decided(lowestOf(top), "analysis");
}

/** The chosen card's best rival made or beat the contract nearly as often, or took nearly as many tricks. */
function isClose(card: Card, outcomes: CardOutcome[]): boolean {
  const chosen = outcomes.find((row) => row.card.suit === card.suit && row.card.rank === card.rank);
  const rival = outcomes.find((row) => row.card.suit !== card.suit || row.card.rank !== card.rank);
  if (!chosen || !rival) return false;
  const gap = chosen.success - rival.success;
  return gap < 0.1 && (gap > 1e-9 || chosen.tricks - rival.tricks < 0.5);
}

export interface Layout {
  hands: Record<Seat, Card[]>;
  /** 1 for a layout that fits every call; less for each call it does not explain. */
  weight: number;
}

/** The layouts this player would solve now, for inspection and tests. */
export function sampleLayouts(view: PlayerView, options: SamplerOptions = DEFAULT_SAMPLER, bidding: Bidding | null = null): Layout[] {
  const hidden = SEATS.filter((seat) => !view.hands[seat]);
  if (hidden.length !== 2) return [];
  return chooseLayouts(view, hidden, mulberry32(seedFor(view)), options, bidding);
}

/**
 * The layouts to solve. Deal many candidates and count, for each, the calls a hidden
 * player would not have made holding it (by the robots' own bidding). Then, for the
 * candidates that fit the bidding best, replay the play from the first trick and count
 * the cards a hidden player's rules would not have chosen. Solve the layouts with the
 * fewest misses, each weighted by how well it fits.
 */
function chooseLayouts(
  view: PlayerView,
  hidden: Seat[],
  rng: () => number,
  options: SamplerOptions,
  bidding: Bidding | null,
): Layout[] {
  if (options.candidates <= 0) {
    const out: Layout[] = [];
    for (let i = 0; i < options.worlds; i++) {
      const hands = dealHidden(view, hidden, rng);
      if (hands) out.push({ hands, weight: 1 });
    }
    return out;
  }
  const played = playedBy(view);
  let scored: { hands: Record<Seat, Card[]>; misses: number }[] = [];
  for (let i = 0; i < Math.max(options.candidates, options.worlds); i++) {
    const hands = dealHidden(view, hidden, rng);
    if (!hands) continue;
    let misses = 0;
    if (bidding) for (const seat of hidden) misses += callMisses(seat, [...hands[seat], ...played[seat]], bidding);
    scored.push({ hands, misses });
  }
  // Stable sorts keep the random order among layouts that fit equally well.
  scored.sort((a, b) => a.misses - b.misses);
  if (options.playReads > 0) {
    scored = scored.slice(0, Math.max(options.playReads, options.worlds));
    const hint = bidding ? leadHint(bidding.auction, view.openingLeader) : null;
    for (const layout of scored) layout.misses += playMisses(view, layout.hands, played, new Set(hidden), hint, options);
    scored.sort((a, b) => a.misses - b.misses);
  }
  return scored.slice(0, options.worlds).map(({ hands, misses }) => ({ hands, weight: MISMATCH_WEIGHT ** misses }));
}

/**
 * Replay the play so far on this layout and count the cards a hidden player chose that
 * the rules would not have chosen holding it. Only tricks the rules decide are read:
 * in the endgame the robots analyse instead, and that is too costly to replay.
 */
function playMisses(
  view: PlayerView,
  hands: Record<Seat, Card[]>,
  played: Record<Seat, Card[]>,
  hidden: Set<Seat>,
  hint: Suit | null,
  options: SamplerOptions,
): number {
  const dealt = {} as Record<Seat, Card[]>;
  for (const seat of SEATS) dealt[seat] = [...hands[seat], ...played[seat]];
  const sequence = [...view.tricks.flatMap((trick) => trick.cards), ...view.currentTrick];
  const ruled = Math.max(0, 13 - options.endgameTricks) * 4;
  let state = startPlay(view.contract, dealt);
  let misses = 0;
  for (let i = 0; i < sequence.length && i < ruled; i++) {
    const { seat, card } = sequence[i]!;
    const controller = seat === state.dummy ? view.contract.declarer : seat;
    if (hidden.has(controller)) {
      const choice = chooseCard(playerView(state), i === 0 ? hint : null);
      if (choice.suit !== card.suit || choice.rank !== card.rank) misses += 1;
    }
    state = applyPlay(state, card);
  }
  return misses;
}

/** Calls this seat made that the robots' bidding would not have made with this hand. */
function callMisses(seat: Seat, hand: Card[], bidding: Bidding): number {
  const { auction, vul } = bidding;
  let misses = 0;
  for (let i = 0; i < auction.calls.length; i++) {
    const entry = auction.calls[i]!;
    if (entry.seat !== seat) continue;
    const before: AuctionState = { dealer: auction.dealer, calls: auction.calls.slice(0, i), finished: false, passedOut: false };
    if (!callsEqual(chooseCall(seat, hand, before, vul), entry.call)) misses += 1;
  }
  return misses;
}

/** Cards each seat has played so far, to rebuild a hidden hand as it was dealt. */
function playedBy(view: PlayerView): Record<Seat, Card[]> {
  const out: Record<Seat, Card[]> = { N: [], E: [], S: [], W: [] };
  for (const trick of view.tricks) for (const play of trick.cards) out[play.seat].push(play.card);
  for (const play of view.currentTrick) out[play.seat].push(play.card);
  return out;
}

function lowestOf(cards: Card[]): Card {
  return cards.reduce((low, card) => (card.rank < low.rank ? card : low));
}

/** Seats that have failed to follow a suit, so cannot hold it. */
function shownOut(view: PlayerView, seat: Seat): Set<Suit> {
  const out = new Set<Suit>();
  for (const trick of [...view.tricks.map((t) => t.cards), view.currentTrick]) {
    const led = trick[0]?.card.suit;
    if (!led) continue;
    for (const play of trick) if (play.seat === seat && play.card.suit !== led) out.add(led);
  }
  return out;
}

function cardsLeft(view: PlayerView, seat: Seat): number {
  let played = 0;
  for (const trick of view.tricks) played += trick.cards.filter((play) => play.seat === seat).length;
  played += view.currentTrick.filter((play) => play.seat === seat).length;
  return 13 - played;
}

/** One random layout of the unseen cards between the two hidden seats, or null if none fits. */
function dealHidden(view: PlayerView, hidden: Seat[], rng: () => number): Record<Seat, Card[]> | null {
  const seen = new Set<string>();
  for (const seat of SEATS) for (const card of view.hands[seat] ?? []) seen.add(cardKey(card));
  for (const trick of view.tricks) for (const play of trick.cards) seen.add(cardKey(play.card));
  for (const play of view.currentTrick) seen.add(cardKey(play.card));
  const unseen = createDeck().filter((card) => !seen.has(cardKey(card)));

  const [a, b] = hidden as [Seat, Seat];
  const voidA = shownOut(view, a);
  const voidB = shownOut(view, b);
  const handA: Card[] = [];
  const handB: Card[] = [];
  const free: Card[] = [];
  for (const card of unseen) {
    if (voidA.has(card.suit) && voidB.has(card.suit)) return null;
    if (voidA.has(card.suit)) handB.push(card);
    else if (voidB.has(card.suit)) handA.push(card);
    else free.push(card);
  }
  const needA = cardsLeft(view, a) - handA.length;
  const needB = cardsLeft(view, b) - handB.length;
  if (needA < 0 || needB < 0 || needA + needB !== free.length) return null;
  for (let i = free.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [free[i], free[j]] = [free[j]!, free[i]!];
  }
  handA.push(...free.slice(0, needA));
  handB.push(...free.slice(needA));

  const hands = {} as Record<Seat, Card[]>;
  for (const seat of SEATS) hands[seat] = view.hands[seat] ? [...view.hands[seat]!] : [];
  hands[a] = handA;
  hands[b] = handB;
  return hands;
}

/** A seed from the play so far, so the same position always gets the same layouts. */
function seedFor(view: PlayerView): number {
  let h = 2166136261;
  const mix = (text: string) => {
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  };
  mix(view.viewer);
  for (const trick of view.tricks) for (const play of trick.cards) mix(cardKey(play.card));
  for (const play of view.currentTrick) mix(cardKey(play.card));
  return h >>> 0;
}
