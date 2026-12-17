import { cardKey, createDeck, mulberry32, sideOf } from "../cards";
import { legalPlays } from "../play";
import { SEATS, type Card, type PlayerView, type Seat, type Suit } from "../types";
import { chooseCard } from "./playCard";
import { Solver } from "./solver";

/**
 * Card play by sampled double-dummy analysis, for the last tricks of a deal.
 *
 * The hidden cards are dealt at random many times, consistent with what this
 * player has seen: cards played, hands in view, and suits a player has shown out
 * of. Each layout is solved exactly, and the card that makes (or defeats) the
 * contract in the most layouts wins, with tricks as the tie-break. Earlier in the
 * deal, or if the solver runs out of budget, the rule-based robot decides.
 *
 * Layouts are not yet weighted by the auction or by the cards opponents chose to play.
 */

export interface SamplerOptions {
  /** Use the solver once this many tricks or fewer remain (counting the one under way). */
  endgameTricks: number;
  /** Hidden layouts to deal for each decision. */
  worlds: number;
  /** Solver node budget for one decision, across all layouts. */
  maxNodes: number;
}

export const DEFAULT_SAMPLER: SamplerOptions = { endgameTricks: 6, worlds: 24, maxNodes: 600_000 };

export function chooseCardBySampling(
  view: PlayerView,
  partnerSuitHint: Suit | null = null,
  options: SamplerOptions = DEFAULT_SAMPLER,
): Card {
  const fallback = () => chooseCard(view, partnerSuitHint);
  const legal = legalPlays(view);
  if (legal.length === 1) return legal[0]!;
  const remaining = 13 - view.tricks.length;
  if (remaining > options.endgameTricks || !view.dummyVisible) return fallback();

  const hidden = SEATS.filter((seat) => !view.hands[seat]);
  if (hidden.length !== 2) return fallback();

  const declarerSide = sideOf(view.contract.declarer);
  const mySide = sideOf(view.viewer);
  const need = view.contract.level + 6;
  const won = SEATS.filter((seat) => sideOf(seat) === declarerSide).reduce((sum, seat) => sum + view.tricksWon[seat], 0);

  const rng = mulberry32(seedFor(view));
  const made = new Map<string, number>();
  const tricks = new Map<string, number>();
  let budget = options.maxNodes;
  let dealt = 0;
  for (let w = 0; w < options.worlds; w++) {
    const hands = dealHidden(view, hidden, rng);
    if (!hands) continue;
    const solver = new Solver({ hands, trump: view.trump, turn: view.turn, currentTrick: view.currentTrick });
    const each = solver.solveEach(budget);
    if (!each) return fallback();
    budget -= solver.searched;
    dealt += 1;
    for (const card of legal) {
      const ns = each.get(cardKey(card))!;
      const ours = declarerSide === "NS" ? ns : remaining - ns;
      const key = cardKey(card);
      if (won + ours >= need) made.set(key, (made.get(key) ?? 0) + 1);
      const mine = mySide === declarerSide ? ours : remaining - ours;
      tricks.set(key, (tricks.get(key) ?? 0) + mine);
    }
  }
  if (dealt === 0) return fallback();

  const score = (card: Card) => {
    const key = cardKey(card);
    const makes = made.get(key) ?? 0;
    const success = mySide === declarerSide ? makes : dealt - makes;
    return success * 1000 + (tricks.get(key) ?? 0);
  };
  const best = Math.max(...legal.map(score));
  const top = legal.filter((card) => score(card) === best);
  if (top.length === 1) return top[0]!;
  // Equal on every layout: let the rules choose among them, so the style stays familiar.
  const rule = fallback();
  return top.find((card) => card.suit === rule.suit && card.rank === rule.rank) ?? lowestOf(top);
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
