import { bidHistory, gameLevel } from "../auction";
import { partnerOf, sideOf } from "../cards";
import { trickWinner } from "../play";
import { SEATS, type AuctionState, type Call, type Card, type PlayerView, type Seat, type Side, type Suit } from "../types";
import { chooseCall } from "./bid";
import { evaluate } from "./evaluate";
import { leadHint } from "./playCard";
import { analyseCard, DEFAULT_SAMPLER, type CardOutcome, type SamplerOptions } from "./sampler";

/**
 * Advice for the human player: the call or card the robots would choose in their
 * seat, with the facts behind it. It sees exactly what that player sees: their own
 * hand, dummy once it is down, the auction and the cards played. Never another hand.
 */

/** What a suggested call says, in the robots' agreement. */
export type CallMeaning =
  | { kind: "open-pass" }
  | { kind: "open-1nt" }
  | { kind: "open-2nt" }
  | { kind: "open-2c" }
  | { kind: "open-weak-two"; suit: Suit }
  | { kind: "open-preempt"; suit: Suit }
  | { kind: "open-major"; suit: Suit }
  | { kind: "open-minor"; suit: Suit }
  | { kind: "stayman" }
  | { kind: "transfer"; suit: Suit }
  | { kind: "raise"; suit: Suit }
  | { kind: "new-suit"; suit: Suit }
  | { kind: "rebid"; suit: Suit }
  | { kind: "overcall"; suit: Suit }
  | { kind: "notrump" }
  | { kind: "takeout-double" }
  | { kind: "negative-double" }
  | { kind: "double" }
  | { kind: "redouble" }
  | { kind: "pass" };

export interface CallAdvice {
  call: Call;
  hcp: number;
  /** Suit lengths, spades first. */
  lengths: Record<Suit, number>;
  balanced: boolean;
  meaning: CallMeaning;
  /** The bid reaches game or slam, or null for neither. */
  reaches: "game" | "small-slam" | "grand-slam" | null;
}

export function adviseCall(
  seat: Seat,
  hand: Card[],
  auction: AuctionState,
  vul: Record<Side, boolean>,
): CallAdvice {
  const call = chooseCall(seat, hand, auction, vul);
  const ev = evaluate(hand);
  let reaches: CallAdvice["reaches"] = null;
  if (call.type === "bid") {
    if (call.level === 7) reaches = "grand-slam";
    else if (call.level === 6) reaches = "small-slam";
    else if (call.level >= gameLevel(call.strain)) reaches = "game";
  }
  return {
    call,
    hcp: ev.hcp,
    lengths: { ...ev.len },
    balanced: ev.balanced,
    meaning: meaningOf(seat, call, auction),
    reaches,
  };
}

export function meaningOf(seat: Seat, call: Call, auction: AuctionState): CallMeaning {
  const history = bidHistory(auction);
  const side = sideOf(seat);
  const ours = history.filter((entry) => sideOf(entry.seat) === side);
  const theirs = history.filter((entry) => sideOf(entry.seat) !== side);
  const partner = partnerOf(seat);
  const partnerBids = ours.filter((entry) => entry.seat === partner);
  const myBids = ours.filter((entry) => entry.seat === seat);

  if (history.length === 0) return openingMeaning(call);
  if (call.type === "redouble") return { kind: "redouble" };
  if (call.type === "pass") return { kind: "pass" };
  if (call.type === "double") {
    if (ours.length === 0) return { kind: "takeout-double" };
    const opened = history[0]!;
    if (opened.seat === partner && myBids.length === 0 && theirs.length > 0) return { kind: "negative-double" };
    return { kind: "double" };
  }
  if (call.strain === "NT") return { kind: "notrump" };
  const suit = call.strain;
  const first = history[0]!;
  // The conventional answers to partner's 1NT opening.
  if (first.seat === partner && first.level === 1 && first.strain === "NT" && myBids.length === 0 && theirs.length === 0 && call.level === 2) {
    if (suit === "C") return { kind: "stayman" };
    if (suit === "D") return { kind: "transfer", suit: "H" };
    if (suit === "H") return { kind: "transfer", suit: "S" };
  }
  if (partnerBids.some((entry) => entry.strain === suit)) return { kind: "raise", suit };
  if (myBids.some((entry) => entry.strain === suit)) return { kind: "rebid", suit };
  if (ours.length === 0 && theirs.length > 0) return { kind: "overcall", suit };
  return { kind: "new-suit", suit };
}

function openingMeaning(call: Call): CallMeaning {
  if (call.type !== "bid") return { kind: "open-pass" };
  if (call.strain === "NT") return call.level === 1 ? { kind: "open-1nt" } : { kind: "open-2nt" };
  const suit = call.strain;
  if (call.level === 2 && suit === "C") return { kind: "open-2c" };
  if (call.level === 2) return { kind: "open-weak-two", suit };
  if (call.level >= 3) return { kind: "open-preempt", suit };
  return suit === "H" || suit === "S" ? { kind: "open-major", suit } : { kind: "open-minor", suit };
}

/** What the suggested card does on this trick. */
export type CardRole =
  | "only-card"
  | "opening-lead"
  | "lead"
  | "win"
  | "partner-winning"
  | "duck"
  | "ruff"
  | "discard";

export interface PlayAdvice {
  card: Card;
  /** The seat the card comes from: the viewer's own hand, or dummy when declaring. */
  from: Seat;
  role: CardRole;
  source: "forced" | "rules" | "analysis";
  layouts: number;
  /** The suggested card's result, and the best different card's, when analysis decided. */
  chosen: CardOutcome | null;
  nextBest: CardOutcome | null;
  /** Tricks the contract calls for, those the declaring side still needs, and the tricks each side has won. */
  target: number;
  declarerNeeds: number;
  declarerWon: number;
  defendersWon: number;
  /** The viewer's side is declaring. */
  declaring: boolean;
  /** Suits other players have shown out of, in the order they did. */
  voids: { seat: Seat; suit: Suit }[];
  /** Trumps the viewer cannot see that have not been played; null at notrump. */
  hiddenTrumps: number | null;
}

/**
 * The card the robots would play for whoever's turn it is, seen from that player's
 * chair. Takes up to the sampler's time limit when the analysis runs.
 */
export function advisePlay(
  view: PlayerView,
  auction: AuctionState | null,
  vul: Record<Side, boolean> | null,
  options: SamplerOptions = DEFAULT_SAMPLER,
): PlayAdvice {
  const opening = view.tricks.length === 0 && view.currentTrick.length === 0;
  const hint = opening && auction ? leadHint(auction, view.openingLeader) : null;
  const bidding = auction && vul ? { auction, vul } : null;
  const analysis = analyseCard(view, hint, options, bidding);
  const card = analysis.card;
  const declarerSide = sideOf(view.contract.declarer);
  const declarerWon = SEATS.filter((seat) => sideOf(seat) === declarerSide).reduce((sum, seat) => sum + view.tricksWon[seat], 0);
  const played = view.tricks.length;
  const chosen = analysis.outcomes.find((row) => row.card.suit === card.suit && row.card.rank === card.rank) ?? null;
  const nextBest = analysis.outcomes.find((row) => row.card.suit !== card.suit || row.card.rank !== card.rank) ?? null;
  return {
    card,
    from: view.turn,
    role: roleOf(view, card, analysis.source === "forced"),
    source: analysis.source,
    layouts: analysis.layouts,
    chosen,
    nextBest,
    target: view.contract.level + 6,
    declarerNeeds: Math.max(0, view.contract.level + 6 - declarerWon),
    declarerWon,
    defendersWon: played - declarerWon,
    declaring: sideOf(view.viewer) === declarerSide,
    voids: shownOut(view),
    hiddenTrumps: view.trump ? hiddenCount(view, view.trump) : null,
  };
}

function roleOf(view: PlayerView, card: Card, forced: boolean): CardRole {
  const trick = view.currentTrick;
  if (forced) return "only-card";
  if (trick.length === 0) return view.tricks.length === 0 ? "opening-lead" : "lead";
  const led = trick[0]!.card.suit;
  const winner = trickWinner(trick, view.trump);
  const withCard = trickWinner([...trick, { seat: view.turn, card }], view.trump);
  if (card.suit !== led) {
    if (withCard === view.turn) return "ruff";
    return "discard";
  }
  if (withCard === view.turn) return "win";
  if (sideOf(winner) === sideOf(view.turn)) return "partner-winning";
  return "duck";
}

/** Each seat that failed to follow suit, from the public record of tricks. */
function shownOut(view: PlayerView): { seat: Seat; suit: Suit }[] {
  const found: { seat: Seat; suit: Suit }[] = [];
  const seen = new Set<string>();
  const tricks = [...view.tricks.map((trick) => trick.cards), view.currentTrick];
  for (const cards of tricks) {
    const led = cards[0]?.card.suit;
    if (!led) continue;
    for (const { seat, card } of cards) {
      if (card.suit === led || seat === view.viewer || seat === view.dummy) continue;
      const key = `${seat}${led}`;
      if (seen.has(key)) continue;
      seen.add(key);
      found.push({ seat, suit: led });
    }
  }
  return found;
}

function hiddenCount(view: PlayerView, suit: Suit): number {
  let count = 13;
  for (const seat of SEATS) count -= view.hands[seat]?.filter((card) => card.suit === suit).length ?? 0;
  for (const trick of view.tricks) count -= trick.cards.filter(({ card }) => card.suit === suit).length;
  count -= view.currentTrick.filter(({ card }) => card.suit === suit).length;
  return count;
}
