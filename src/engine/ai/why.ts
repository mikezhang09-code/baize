import { bidHistory, gameLevel, type BidEntry } from "../auction";
import { partnerOf, sideOf } from "../cards";
import { trickWinner } from "../play";
import type { AuctionState, Call, Card, Seat, Strain, Suit, TrickCard } from "../types";
import { meaningOf, type CallMeaning } from "./coach";
import type { PlayReason } from "./playCard";

/**
 * The short reasons behind the robots' calls and cards, for the "Why?" note.
 *
 * A call's reason is worked out from the auction alone: what the call shows in the
 * robots' agreement, as a player would explain it to the opponents across the table.
 * It never looks at a hand, so it cannot give one away.
 *
 * A card's reason is the technique the robot used (see PlayReason), and what the card
 * did on the trick, which everyone can see once it is played.
 */

/** A finer reading of a call in a common position, with the agreed range where there is one. */
export type CallDetail =
  | "open-one"
  | "nt-pass"
  | "nt-stayman"
  | "nt-invite"
  | "nt-game"
  | "nt-quantitative"
  | "nt-slam"
  | "2nt-pass"
  | "2nt-game"
  | "2nt-major"
  | "2nt-quantitative"
  | "2nt-slam"
  | "2c-wait"
  | "2c-suit"
  | "2c-notrump"
  | "suit-pass"
  | "raise-simple"
  | "raise-invite"
  | "raise-game"
  | "minor-raise"
  | "minor-limit"
  | "minor-game"
  | "new-suit-one"
  | "new-suit-two"
  | "resp-1nt"
  | "resp-2nt"
  | "resp-3nt"
  | "preempt-pass"
  | "preempt-raise"
  | "preempt-game"
  | "preempt-3nt"
  | "ace-ask"
  | "ace-answer"
  | "ace-signoff"
  | "ace-slam";

export interface CallWhy {
  kind: "call";
  meaning: CallMeaning;
  detail: CallDetail | null;
  /** For an answer to Blackwood: the aces shown, 0 meaning none or all four. */
  aces?: number;
  reaches: "game" | "small-slam" | "grand-slam" | null;
}

/** What the card did on the trick, which every player can see. */
export type PlayRole = "lead" | "follow" | "ruff" | "discard";

export interface CardWhy {
  kind: "card";
  reason: PlayReason;
  role: PlayRole;
  /** The analysis chose it, but another card came close. */
  closeCall?: boolean;
}

export type Why = CallWhy | CardWhy;

/**
 * The reasons for one deal, kept beside the auction and the play: calls[i] is for
 * auction.calls[i], and cards[i] for the i-th card played (trick by trick). An entry is
 * null where a person, not a robot, chose.
 */
export interface WhyLog {
  calls: (CallWhy | null)[];
  cards: (CardWhy | null)[];
}

export function emptyWhyLog(): WhyLog {
  return { calls: [], cards: [] };
}

/** The reason for a call, from the auction before it. Reads no hand. */
export function explainCall(seat: Seat, call: Call, before: AuctionState): CallWhy {
  let reaches: CallWhy["reaches"] = null;
  if (call.type === "bid") {
    if (call.level === 7) reaches = "grand-slam";
    else if (call.level === 6) reaches = "small-slam";
    else if (call.level >= gameLevel(call.strain)) reaches = "game";
  }
  const why: CallWhy = { kind: "call", meaning: meaningOf(seat, call, before), detail: null, reaches };
  const aces = blackwood(seat, call, before);
  if (aces) {
    why.detail = aces.detail;
    if (aces.aces !== undefined) why.aces = aces.aces;
    return why;
  }
  why.detail = detailOf(seat, call, before);
  return why;
}

function detailOf(seat: Seat, call: Call, before: AuctionState): CallDetail | null {
  const history = bidHistory(before);
  if (history.length === 0) {
    if (before.calls.some((entry) => entry.call.type !== "pass")) return null;
    return call.type === "bid" && call.level === 1 && call.strain !== "NT" ? "open-one" : null;
  }
  // From here, only partner's opening and this player's first answer to it, with the
  // opponents silent: the positions where the agreement gives a clear range.
  const partner = partnerOf(seat);
  const others = before.calls.filter((entry) => entry.call.type !== "pass");
  if (others.length !== 1 || others[0]!.seat !== partner) return null;
  const open = history[0]!;
  return firstAnswer(call, open);
}

function firstAnswer(call: Call, open: BidEntry): CallDetail | null {
  const level = call.type === "bid" ? call.level : 0;
  const strain = call.type === "bid" ? call.strain : null;
  const isPass = call.type === "pass";
  if (call.type === "double" || call.type === "redouble") return null;

  if (open.level === 1 && open.strain === "NT") {
    if (isPass) return "nt-pass";
    if (level === 2 && strain === "C") return "nt-stayman";
    if (level === 2 && strain === "NT") return "nt-invite";
    if (level === 3 && strain === "NT") return "nt-game";
    if (level === 4 && strain === "NT") return "nt-quantitative";
    if (level === 6 && strain === "NT") return "nt-slam";
    return null;
  }
  if (open.level === 2 && open.strain === "NT") {
    if (isPass) return "2nt-pass";
    if (level === 3 && strain === "NT") return "2nt-game";
    if (level === 4 && (strain === "H" || strain === "S")) return "2nt-major";
    if (level === 4 && strain === "NT") return "2nt-quantitative";
    if (level === 6 && strain === "NT") return "2nt-slam";
    return null;
  }
  if (open.level === 2 && open.strain === "C") {
    if (level === 2 && strain === "D") return "2c-wait";
    if (level === 2 && strain === "NT") return "2c-notrump";
    if (strain && strain !== "NT" && level <= 3) return "2c-suit";
    return null;
  }
  if (open.strain === "NT") return null;
  const suit = open.strain as Suit;

  // A weak two or a preempt (a three-level club opening is read as a preempt too, but
  // the robots' answers to it follow other rules, so it gets no range here).
  if (open.level >= 2) {
    if (suit === "C") return null;
    if (isPass) return "preempt-pass";
    if (strain === suit && level === open.level + 1) return "preempt-raise";
    if (strain === suit && level > open.level + 1) return "preempt-game";
    if (open.level === 2 && level === 3 && strain === "NT") return "preempt-3nt";
    return null;
  }

  // Partner opened one of a suit.
  if (isPass) return "suit-pass";
  if (!strain) return null;
  const major = suit === "H" || suit === "S";
  if (strain === suit) {
    if (major && level === 2) return "raise-simple";
    if (major && level === 3) return "raise-invite";
    if (major && level === 4) return "raise-game";
    if (!major && level === 2) return "minor-raise";
    if (!major && level === 3) return "minor-limit";
    if (!major && level === 5) return "minor-game";
    return null;
  }
  if (strain === "NT") {
    if (level === 1) return "resp-1nt";
    if (level === 2) return "resp-2nt";
    if (level === 3 && !major) return "resp-3nt";
    return null;
  }
  if (level === 1) return "new-suit-one";
  const cheapest = strainOrder(strain) > strainOrder(suit) ? 1 : 2;
  if (level === 2 && cheapest === 2) return "new-suit-two";
  return null;
}

function strainOrder(strain: Strain): number {
  return { C: 0, D: 1, H: 2, S: 3, NT: 4 }[strain];
}

/**
 * The agreed suit for Blackwood, as the robots read it: the suit partner bid just
 * before a jump to 4NT, or the last suit both partners have bid.
 */
function agreedSuit(ours: BidEntry[]): Suit | null {
  const before = ours[ours.length - 1];
  if (ours.length === 1 && before && before.strain !== "NT") return before.strain as Suit;
  for (let i = ours.length - 1; i >= 0; i--) {
    const entry = ours[i]!;
    if (entry.strain === "NT") continue;
    if (ours.some((other) => other.seat !== entry.seat && other.strain === entry.strain)) return entry.strain as Suit;
  }
  return null;
}

/** Simple Blackwood: the ask, the answer by aces, and the asker's decision after it. */
function blackwood(seat: Seat, call: Call, before: AuctionState): { detail: CallDetail; aces?: number } | null {
  if (call.type !== "bid") return null;
  const side = sideOf(seat);
  const ours = bidHistory(before).filter((entry) => sideOf(entry.seat) === side);
  if (call.level === 4 && call.strain === "NT") {
    return agreedSuit(ours) ? { detail: "ace-ask" } : null;
  }
  const fourNT = ours.findIndex((entry) => entry.level === 4 && entry.strain === "NT");
  if (fourNT < 0) return null;
  const trump = agreedSuit(ours.slice(0, fourNT));
  if (!trump) return null;
  const asker = ours[fourNT]!.seat;
  const after = ours.slice(fourNT + 1);
  const acted = before.calls.filter((entry) => entry.call.type !== "pass");
  const last = acted[acted.length - 1];
  if (asker === partnerOf(seat) && after.length === 0 && last?.seat === asker && call.level === 5 && call.strain !== "NT") {
    return { detail: "ace-answer", aces: { C: 0, D: 1, H: 2, S: 3 }[call.strain] };
  }
  if (asker === seat && after.length === 1 && after[0]!.level === 5 && call.strain === trump) {
    if (call.level === 5) return { detail: "ace-signoff" };
    if (call.level === 6) return { detail: "ace-slam" };
  }
  return null;
}

/** What a card does on the trick it joins. Uses only the trick so far and the card itself. */
export function roleOf(trick: TrickCard[], trump: Suit | null, card: Card): PlayRole {
  const led = trick[0]?.card.suit;
  if (!led) return "lead";
  if (card.suit === led) return "follow";
  return trump && card.suit === trump ? "ruff" : "discard";
}

/** The table at the moment a card is chosen: enough to say what the card does, and nothing hidden. */
export interface CardMoment {
  currentTrick: TrickCard[];
  trump: Suit | null;
  turn: Seat;
  dummy: Seat;
}

/** Declarer's plans that show what the other hand holds: fine from hand toward dummy, which is open. */
const PLANS_ON_CLOSED_HAND = new Set<PlayReason>(["lead-toward", "cross-to-winners", "ruff-short-hand", "trumps-drop"]);

/**
 * The reason to show for a card, made safe to send to every player. A card that was
 * the only legal one is described by its place in the trick, since "no choice" would
 * show that the robot had no other card in the suit. A lead from dummy toward
 * declarer's closed hand does not say what it hopes to find there.
 */
export function cardWhy(at: CardMoment, card: Card, reason: PlayReason, closeCall = false): CardWhy {
  const trick = at.currentTrick;
  const role = roleOf(trick, at.trump, card);
  let shown = reason;
  if (reason === "forced" && trick.length > 0) {
    const winning = trickWinner(trick, at.trump);
    if (winning === partnerOf(at.turn)) shown = "partner-winning";
    else if (trick.length === 1) shown = role === "ruff" ? "second-hand-ruff" : "second-hand";
    else shown = trick.length === 2 ? "third-hand" : "last-hand";
  }
  if (at.turn === at.dummy && PLANS_ON_CLOSED_HAND.has(reason)) shown = "dummy-lead";
  const why: CardWhy = { kind: "card", reason: shown, role };
  if (closeCall && shown === "analysis") why.closeCall = true;
  return why;
}

/** The index a card will have in WhyLog.cards: cards already played in earlier tricks and this one. */
export function playIndex(play: { tricks: unknown[]; currentTrick: unknown[] }): number {
  return play.tricks.length * 4 + play.currentTrick.length;
}
