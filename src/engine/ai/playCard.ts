import { bidHistory } from "../auction";
import { partnerOf, sideOf } from "../cards";
import { beats, legalPlays } from "../play";
import type { AuctionState, Card, PlayerView, Seat, Suit } from "../types";

/**
 * Why the rules chose a card, as a short public code for the "Why?" note. Each code
 * describes the technique, never the cards still hidden: two branches that differ only
 * by an unseen holding (second hand low, or second hand taking a sure winner) share
 * one code, so a note about a robot's card tells no more than its play does.
 */
export type PlayReason =
  | "forced"
  | "lead-partner-suit"
  | "lead-sequence"
  | "lead-standard"
  | "return-partner-suit"
  | "ruff-short-hand"
  | "draw-trumps"
  | "trumps-drop"
  | "lead-toward"
  | "cash-winner"
  | "cross-to-winners"
  | "develop-suit"
  | "partner-winning"
  | "second-hand"
  | "second-hand-ruff"
  | "third-hand-high"
  | "third-hand"
  | "last-hand"
  | "let-partner-win"
  | "declarer-second-win"
  | "win-cheaply"
  | "analysis"
  | "rule"
  /** Set by the "Why?" note, never by the rules: a lead from dummy whose plan rests on declarer's closed hand. */
  | "dummy-lead";

/** The reason behind the card the rules picked last. Set on the way out; it never steers a choice. */
let reason: PlayReason = "rule";

function because(code: PlayReason, card: Card): Card {
  reason = code;
  return card;
}

/** Switches for each technique, so each can be measured on its own. */
export const PLAY_RULES = {
  leadPartnerSuit: true,
  secondHandRuff: true,
  smartDiscard: true,
  ruffInShortHand: true,
  returnPartnerSuit: true,
  /** Declarer's side in second seat wins with a top card when partner, playing last, is short in the suit. */
  declarerSecondSeat: true,
  /** Declarer's side in second seat, out of the suit, discards rather than ruffs when partner holds the top card. */
  letPartnerWin: true,
  /** With nine or more cards missing a lone queen (eleven missing the king), play for the drop. */
  playForDrop: true,
  /** In notrump, declarer keeps its last stopper in a suit the opponents still hold several cards of. */
  keepStopper: true,
  /** In notrump, declarer sets up the suit that promises the most tricks, leading high from the short hand. */
  developBestSuit: true,
};

/**
 * The suit the opening leader's partner bid naturally, so the leader can lead it.
 * Artificial bids (a strong 2♣ opening, Stayman and transfers over 1NT) do not count.
 */
export function leadHint(auction: AuctionState, leader: Seat): Suit | null {
  const partner = partnerOf(leader);
  const history = bidHistory(auction);
  let hint: Suit | null = null;
  history.forEach((entry, index) => {
    if (entry.seat !== partner || entry.strain === "NT") return;
    if (index === 0 && entry.level === 2 && entry.strain === "C") return;
    const before = history[index - 1];
    if (before && before.seat === partnerOf(partner) && before.level === 1 && before.strain === "NT" && entry.level === 2 && entry.strain !== "S") return;
    hint = entry.strain as Suit;
  });
  return hint;
}

/** The card to lead in partner's suit: the ace against a suit contract, top of a sequence or a doubleton, low from an honour, high from small cards. */
function leadInPartnersSuit(cards: Card[], trump: Suit | null): Card {
  if (trump && cards.some((card) => card.rank === 14)) return highest(cards);
  const top = sequenceTop(cards);
  if (top) return top;
  if (cards.length <= 2) return highest(cards);
  if (cards.some((card) => card.rank >= 11)) return lowest(cards);
  return highest(cards);
}

/** A hand this player can see. Asking for a closed hand is a bug, so it throws. */
function handOf(state: PlayerView, seat: Seat): Card[] {
  const hand = state.hands[seat];
  if (!hand) throw new Error(`${state.viewer} cannot see ${seat}'s hand`);
  return hand;
}

function lowest(cards: Card[]): Card {
  return [...cards].sort((a, b) => a.rank - b.rank || a.suit.localeCompare(b.suit))[0]!;
}

function highest(cards: Card[]): Card {
  return [...cards].sort((a, b) => b.rank - a.rank || b.suit.localeCompare(a.suit))[0]!;
}

function ofSuit(cards: Card[], suit: Suit): Card[] {
  return cards.filter((card) => card.suit === suit);
}

function partnerOpeningLead(state: PlayerView): Suit | null {
  const first = state.tricks[0];
  if (!first) return null;
  const lead = first.cards[0];
  if (!lead || lead.seat !== partnerOf(state.turn)) return null;
  return lead.card.suit;
}

function nakedAce(cards: Card[]): boolean {
  const ordered = [...cards].sort((a, b) => b.rank - a.rank);
  return ordered[0]?.rank === 14 && (ordered.length < 2 || ordered[1]!.rank < 13);
}

/** Opening lead: a sequence, then a singleton, then fourth best. An unsupported ace stays in hand. */
function defenseLead(hand: Card[], trump: Suit | null): Card | null {
  const suits = (["S", "H", "D", "C"] as Suit[]).filter((suit) => suit !== trump && ofSuit(hand, suit).length > 0);
  suits.sort((a, b) => ofSuit(hand, b).length - ofSuit(hand, a).length);
  for (const suit of suits) {
    const top = sequenceTop(ofSuit(hand, suit));
    if (top) return because("lead-sequence", top);
  }
  if (trump) {
    const singleton = suits.find((suit) => ofSuit(hand, suit).length === 1 && ofSuit(hand, suit)[0]!.rank < 14);
    if (singleton) return because("lead-standard", ofSuit(hand, singleton)[0]!);
  }
  for (const suit of suits) {
    const cards = ofSuit(hand, suit);
    if (nakedAce(cards) && cards.length > 1 && suits.length > 1) continue;
    if (cards.length >= 4) return because("lead-standard", fourthBest(cards));
    if (cards.length === 3) return because("lead-standard", lowest(cards));
    if (cards.length === 2) return because("lead-standard", highest(cards));
    return because("lead-standard", cards[0]!);
  }
  const fallback = suits[0];
  if (!fallback) return null;
  const cards = ofSuit(hand, fallback);
  return because("lead-standard", cards.length >= 4 ? fourthBest(cards) : lowest(cards));
}

function declarerFallback(mine: Card[], other: Card[], trump: Suit | null, legal: Card[]): Card {
  const suits = (["S", "H", "D", "C"] as Suit[])
    .filter((suit) => suit !== trump && legal.some((card) => card.suit === suit))
    .sort((a, b) => ofSuit(other, b).length - ofSuit(other, a).length || ofSuit(mine, b).length - ofSuit(mine, a).length);
  for (const suit of suits) {
    const my = ofSuit(mine, suit);
    const top = sequenceTop(my);
    if (top) return top;
    const high = highest(my);
    const partnerHigh = ofSuit(other, suit).length ? highest(ofSuit(other, suit)).rank : 0;
    // Keep a lone honor when partner has nothing higher to lead toward.
    if (high.rank >= 12 && my.length > 1 && partnerHigh < high.rank && suits.length > 1) continue;
    return lowest(my);
  }
  return lowest(legal);
}

function sequenceTop(cards: Card[]): Card | null {
  const ordered = [...cards].sort((a, b) => b.rank - a.rank);
  if (ordered.length >= 2 && ordered[0]!.rank === ordered[1]!.rank + 1 && ordered[0]!.rank >= 11) {
    return ordered[0]!;
  }
  return null;
}

function fourthBest(cards: Card[]): Card {
  const ordered = [...cards].sort((a, b) => b.rank - a.rank);
  return ordered[Math.min(3, ordered.length - 1)]!;
}

function playedCards(state: PlayerView): Card[] {
  const cards: Card[] = [];
  for (const trick of state.tricks) for (const play of trick.cards) cards.push(play.card);
  for (const play of state.currentTrick) cards.push(play.card);
  return cards;
}

function cheapestWinner(candidates: Card[], led: Suit, trump: Suit | null, target: Card): Card {
  const winners = candidates.filter((card) => beats(card, target, led, trump));
  const pool = winners.length > 0 ? winners : candidates;
  return [...pool].sort((a, b) => {
    const aTrump = trump && a.suit === trump ? 1 : 0;
    const bTrump = trump && b.suit === trump ? 1 : 0;
    if (aTrump !== bTrump) return aTrump - bTrump;
    return a.rank - b.rank;
  })[0]!;
}

function leadTowardTenace(mine: Card[], other: Card[], trump: Suit | null): Card | null {
  for (const suit of ["S", "H", "D", "C"] as Suit[]) {
    if (suit === trump) continue;
    const my = ofSuit(mine, suit);
    const theirs = ofSuit(other, suit);
    if (my.length === 0 || theirs.length === 0) continue;
    const has = (cards: Card[], rank: number) => cards.some((card) => card.rank === rank);
    if (has(theirs, 14) && has(theirs, 12) && !has(my, 14)) return lowest(my);
    if (has(theirs, 13) && has(theirs, 11) && !has(my, 13) && !has(theirs, 14)) return lowest(my);
  }
  return null;
}

function leadToWinners(mine: Card[], other: Card[], played: Card[], trump: Suit | null): Card | null {
  for (const suit of ["S", "H", "D", "C"] as Suit[]) {
    if (suit === trump) continue;
    const my = ofSuit(mine, suit);
    const theirs = ofSuit(other, suit);
    if (my.length === 0 || theirs.length === 0) continue;
    const outstanding = new Set<number>();
    for (let rank = 2; rank <= 14; rank++) outstanding.add(rank);
    for (const card of [...my, ...theirs, ...played.filter((card) => card.suit === suit)]) outstanding.delete(card.rank);
    if ([...outstanding].some((rank) => rank > highest(theirs).rank)) continue;
    return lowest(my);
  }
  return null;
}

function cashingLead(mine: Card[], other: Card[], played: Card[], trump: Suit | null): Card | null {
  for (const suit of ["S", "H", "D", "C"] as Suit[]) {
    if (suit === trump) continue;
    const my = ofSuit(mine, suit);
    if (my.length === 0) continue;
    const outstanding = new Set<number>();
    for (let rank = 2; rank <= 14; rank++) outstanding.add(rank);
    for (const card of [...my, ...ofSuit(other, suit), ...played.filter((card) => card.suit === suit)]) {
      outstanding.delete(card.rank);
    }
    const top = highest(my);
    const beaten = [...outstanding].some((rank) => rank > top.rank);
    if (beaten) continue;
    if (!trump && PLAY_RULES.keepStopper && lastStopper(mine, other, suit, outstanding)) continue;
    return top;
  }
  return null;
}

/**
 * In notrump, cashing this suit's top card would leave our side with no card the
 * opponents cannot beat, while they keep three or more cards of it: once they get in,
 * they run the suit (the Q from A Q 6 after the A has gone, with J 10 3 still out).
 */
function lastStopper(mine: Card[], other: Card[], suit: Suit, outstanding: Set<number>): boolean {
  if (outstanding.size < 3) return false;
  const ours = [...ofSuit(mine, suit), ...ofSuit(other, suit)].map((card) => card.rank).sort((a, b) => b - a);
  // After the cash, our next card must still beat everything out, or the suit is theirs.
  const next = ours[1];
  if (next === undefined) return true;
  return [...outstanding].some((rank) => rank > next);
}

/**
 * Tricks a suit should bring in if declarer keeps leading it from the top, and the
 * tricks given up on the way: each round our best card meets theirs, and the losers
 * on both sides follow with their lowest cards. Even splits and entries are assumed.
 */
function suitPotential(state: PlayerView, mine: Card[], other: Card[], suit: Suit): { won: number; lost: number } {
  const us = [...ofSuit(mine, suit), ...ofSuit(other, suit)].map((card) => card.rank).sort((a, b) => b - a);
  const known = knownRanks(state, suit);
  const them: number[] = [];
  for (let rank = 14; rank >= 2; rank--) if (!known.has(rank)) them.push(rank);
  const rounds = Math.max(ofSuit(mine, suit).length, ofSuit(other, suit).length);
  let won = 0;
  let lost = 0;
  for (let round = 0; round < rounds && us.length > 0; round++) {
    if (us[0]! > (them[0] ?? 0)) {
      won += 1;
      us.shift();
      us.pop();
      them.pop();
      them.pop();
    } else {
      lost += 1;
      them.shift();
      them.pop();
      us.pop();
      us.pop();
    }
  }
  return { won, lost };
}

/**
 * Notrump declarer: set up the suit with the most tricks to come (K J 9 7 opposite
 * Q 8 6 4 2, not Q J 4 opposite 9 5 2), playing the high cards from the short hand
 * first so the long hand keeps its length. Null when no suit promises a trick, or the
 * best one has no touching top cards to lead.
 */
function developBestSuit(state: PlayerView, mine: Card[], other: Card[], legal: Card[]): Card | null {
  let best: { suit: Suit; won: number; lost: number } | null = null;
  for (const suit of ["S", "H", "D", "C"] as Suit[]) {
    if (!legal.some((card) => card.suit === suit)) continue;
    const { won, lost } = suitPotential(state, mine, other, suit);
    if (won === 0) continue;
    if (!best || won > best.won || (won === best.won && lost < best.lost)) best = { suit, won, lost };
  }
  if (!best) return null;
  const my = ofSuit(mine, best.suit);
  const theirs = ofSuit(other, best.suit);
  // Our touching top cards in the suit; cards already played count as part of the run.
  const known = knownRanks(state, best.suit);
  const ours = new Set([...my, ...theirs].map((card) => card.rank));
  const run = new Set<number>();
  for (let rank = Math.max(...ours); rank >= 2 && known.has(rank); rank--) if (ours.has(rank)) run.add(rank);
  const myRun = my.filter((card) => run.has(card.rank));
  const theirRun = theirs.filter((card) => run.has(card.rank));
  // Only with touching top cards (K Q J, Q J 10): from a lone honour, leading it gives a cheap trick away.
  if (myRun.length + theirRun.length < 2) return null;
  // Partner's top cards in the short hand go first: lead low toward them.
  if (theirRun.length > 0 && theirs.length < my.length) return lowest(my);
  if (myRun.length > 0) return highest(myRun);
  return lowest(my);
}

function chooseLead(state: PlayerView, seatHand: Card[], otherHand: Card[]): Card {
  const trump = state.trump;
  const declarerSide = sideOf(state.contract.declarer) === sideOf(state.turn);
  const legal = legalPlays(state);
  const opening = state.tricks.length === 0 && state.currentTrick.length === 0;

  if (declarerSide && !opening) {
    const played = playedCards(state);
    if (trump && PLAY_RULES.ruffInShortHand) {
      const ruff = ruffInShortHand(state, seatHand, otherHand, trump);
      if (ruff) return because("ruff-short-hand", ruff);
    }
    if (trump) {
      const myTrumps = ofSuit(seatHand, trump);
      const partnerTrumps = ofSuit(otherHand, trump);
      const playedTrumps = played.filter((card) => card.suit === trump).length;
      const outstanding = 13 - myTrumps.length - partnerTrumps.length - playedTrumps;
      if (myTrumps.length > 0 && outstanding > 0 && myTrumps.length + partnerTrumps.length >= outstanding) {
        const partnerHigher = partnerTrumps.some((card) => card.rank > highest(myTrumps).rank);
        const top = highest(myTrumps);
        // Cash the ace, or a sequence, or a top trump no opponent can beat. With nine
        // trumps between the hands, play for the drop rather than finesse.
        if (!partnerHigher && (top.rank === 14 || sequenceTop(myTrumps))) return because("draw-trumps", top);
        const ourSide = sideOf(state.turn);
        let ourPlayedTrumps = 0;
        for (const trick of state.tricks) {
          for (const play of trick.cards) if (play.card.suit === trump && sideOf(play.seat) === ourSide) ourPlayedTrumps += 1;
        }
        const fit = myTrumps.length + partnerTrumps.length + ourPlayedTrumps;
        if (!partnerHigher && isMaster(state, top) && (fit >= 9 || !gapBelow(state, myTrumps))) {
          return because("draw-trumps", top);
        }
        // K opposite A J with ten trumps: cash the king and drop the queen, not finesse for it.
        if (PLAY_RULES.playForDrop && partnerHigher && isMaster(state, top) && dropBeatsFinesse(state, trump, fit)) {
          return because("trumps-drop", top);
        }
        return because("draw-trumps", lowest(myTrumps));
      }
    }
    const toward = leadTowardTenace(seatHand, otherHand, trump);
    if (toward && legal.some((card) => card.suit === toward.suit && card.rank === toward.rank)) return because("lead-toward", toward);
    const cash = cashingLead(seatHand, otherHand, played, trump);
    if (cash) return because("cash-winner", cash);
    const cross = leadToWinners(seatHand, otherHand, played, trump);
    if (cross) return because("cross-to-winners", cross);
    if (!trump && PLAY_RULES.developBestSuit) {
      const develop = developBestSuit(state, seatHand, otherHand, legal);
      if (develop) return because("develop-suit", develop);
    }
    return because("develop-suit", declarerFallback(seatHand, otherHand, trump, legal));
  }

  if (!declarerSide && opening) {
    return defenseLead(seatHand, trump) ?? because("lead-standard", lowest(legal));
  }

  if (!declarerSide) {
    const suits = (["S", "H", "D", "C"] as Suit[]).filter((suit) => suit !== trump && ofSuit(seatHand, suit).length > 0);
    for (const suit of suits) {
      const top = sequenceTop(ofSuit(seatHand, suit));
      if (top && top.rank >= 13) return because("lead-sequence", top);
    }
    const back = partnerOpeningLead(state);
    if (back && back !== trump && ofSuit(seatHand, back).length > 0) {
      const cards = ofSuit(seatHand, back);
      // Return the top of a remaining doubleton, low from three or more.
      if (PLAY_RULES.returnPartnerSuit && cards.length === 2) return because("return-partner-suit", highest(cards));
      return because("return-partner-suit", lowest(cards));
    }
    return defenseLead(seatHand, trump) ?? because("lead-standard", lowest(legal));
  }

  return because("develop-suit", declarerFallback(seatHand, otherHand, trump, legal));
}

/**
 * Ruff losers in the hand with fewer trumps before drawing trumps: lead a losing card
 * in a suit the other hand is void in, when that hand has trumps to spare.
 */
function ruffInShortHand(state: PlayerView, mine: Card[], other: Card[], trump: Suit): Card | null {
  const myTrumps = ofSuit(mine, trump).length;
  const otherTrumps = ofSuit(other, trump).length;
  if (otherTrumps === 0 || otherTrumps >= myTrumps) return null;
  for (const suit of ["S", "H", "D", "C"] as Suit[]) {
    if (suit === trump || ofSuit(other, suit).length > 0) continue;
    const cards = ofSuit(mine, suit);
    const losers = cards.filter((card) => !isMaster(state, card));
    if (losers.length === 0) continue;
    return lowest(losers);
  }
  return null;
}

/**
 * A discard that costs least: not a winner, not a guard for an honour, and for a defender
 * not a card needed to keep length with the visible dummy. Declarer shortens a suit to make a void.
 */
function bestDiscard(state: PlayerView, legal: Card[]): Card {
  const trump = state.trump;
  const hand = handOf(state, state.turn);
  const nonTrump = legal.filter((card) => card.suit !== trump);
  const pool = nonTrump.length ? nonTrump : legal;
  const declarerSide = sideOf(state.turn) === sideOf(state.contract.declarer);
  const watch = declarerSide ? null : state.dummyVisible ? handOf(state, state.dummy) : null;
  let best = pool[0]!;
  let bestScore = Infinity;
  for (const suit of ["S", "H", "D", "C"] as Suit[]) {
    const inSuit = pool.filter((card) => card.suit === suit);
    if (inSuit.length === 0) continue;
    const candidate = lowest(inSuit);
    const held = ofSuit(hand, suit).sort((a, b) => b.rank - a.rank);
    let score = candidate.rank;
    if (isMaster(state, candidate)) score += 100;
    const guardNeed: Record<number, number> = { 13: 2, 12: 3, 11: 4 };
    for (const card of held) {
      const need = guardNeed[card.rank];
      if (need && !isMaster(state, card) && held.length <= need) score += 40;
    }
    if (watch) {
      const dummyLength = ofSuit(watch, suit).length;
      if (dummyLength >= held.length && dummyLength >= 3) score += 30;
    }
    if (declarerSide && trump) score -= (5 - held.length) * 3;
    if (score < bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return best;
}

/** Follow with the lowest card, or discard well when void. */
function lowOrDiscard(state: PlayerView, legal: Card[], led: Suit): Card {
  if (legal.some((card) => card.suit === led) || !PLAY_RULES.smartDiscard) return lowest(legal);
  return bestDiscard(state, legal);
}

/**
 * A defender in second seat who is void ruffs when partner cannot hold a card that beats
 * the one led, using a trump high enough not to be overruffed by a visible dummy in third seat.
 */
function secondHandRuff(state: PlayerView, legal: Card[], ledCard: Card, led: Suit): Card | null {
  const trump = state.trump;
  if (!trump || led === trump || legal.some((card) => card.suit === led)) return null;
  const trumps = ofSuit(legal, trump).sort((a, b) => a.rank - b.rank);
  if (trumps.length === 0) return null;
  const known = knownRanks(state, led);
  for (let rank = ledCard.rank + 1; rank <= 14; rank++) if (!known.has(rank)) return null;
  const third = nextSeat(state.turn);
  let floor = 0;
  if (third === state.dummy && state.dummyVisible && ofSuit(handOf(state, third), led).length === 0) {
    const dummyTrumps = ofSuit(handOf(state, third), trump);
    if (dummyTrumps.length) floor = highest(dummyTrumps).rank;
  }
  return trumps.find((card) => card.rank > floor) ?? null;
}

function shouldHoldUp(state: PlayerView, legal: Card[], led: Suit): boolean {
  if (state.trump) return false;
  const inSuit = legal.filter((card) => card.suit === led);
  const ace = inSuit.some((card) => card.rank === 14);
  const king = inSuit.some((card) => card.rank === 13);
  if (!ace || king || inSuit.length > 3) return false;
  const earlier = state.tricks.filter((trick) => trick.cards[0]?.card.suit === led).length;
  return earlier === 0;
}

function unsafeWinner(state: PlayerView, winner: Card, led: Suit): boolean {
  if (sideOf(state.turn) !== sideOf(state.contract.declarer)) return winner.rank < 14;
  const known = new Set<string>();
  const mark = (card: Card) => known.add(`${card.suit}${card.rank}`);
  for (const card of handOf(state, state.contract.declarer)) mark(card);
  for (const card of handOf(state, state.dummy)) mark(card);
  for (const card of playedCards(state)) mark(card);
  for (const suit of ["S", "H", "D", "C"] as Suit[]) {
    for (let rank = 2; rank <= 14; rank++) {
      if (known.has(`${suit}${rank}`)) continue;
      if (beats({ suit, rank }, winner, led, state.trump)) return true;
    }
  }
  return false;
}

/**
 * Third hand, defending, after partner's lead is still winning. Play high enough
 * to stop the fourth hand from winning cheaply, using the lowest of equal cards.
 * Partner's honour lead is left alone: it is usually the top of a sequence.
 * Returns null when playing low is right.
 */
/** True when no card still out in the suit ranks above this one. */
function isMaster(state: PlayerView, card: Card): boolean {
  const known = knownRanks(state, card.suit);
  for (let rank = card.rank + 1; rank <= 14; rank++) if (!known.has(rank)) return false;
  return true;
}

/** True when an outstanding card sits between this player's top two cards in the suit (K J with the Q out). */
function gapBelow(state: PlayerView, cards: Card[]): boolean {
  const sorted = [...cards].sort((a, b) => b.rank - a.rank);
  if (sorted.length < 2) return false;
  const known = knownRanks(state, sorted[0]!.suit);
  for (let rank = sorted[1]!.rank + 1; rank < sorted[0]!.rank; rank++) if (!known.has(rank)) return true;
  return false;
}

/** Seats that have already failed to follow the given suit, so hold none of it. */
function knownVoid(state: PlayerView, seat: Seat, suit: Suit): boolean {
  for (const trick of [...state.tricks, { cards: state.currentTrick }]) {
    const lead = trick.cards[0];
    if (!lead || lead.card.suit !== suit) continue;
    if (trick.cards.some((play) => play.seat === seat && play.card.suit !== suit)) return true;
  }
  return false;
}

/**
 * The highest card the fourth hand can hold in the led suit, as far as the player in
 * third seat knows. Null when the fourth hand cannot follow suit.
 */
function fourthHandThreat(state: PlayerView, led: Suit): { rank: number; seen: boolean } | null {
  const fourth = nextSeat(state.turn);
  if (fourth === state.dummy && state.dummyVisible) {
    const inSuit = ofSuit(handOf(state, state.dummy), led);
    return inSuit.length ? { rank: highest(inSuit).rank, seen: true } : null;
  }
  if (knownVoid(state, fourth, led)) return null;
  const known = knownRanks(state, led);
  for (let rank = 14; rank >= 2; rank--) if (!known.has(rank)) return { rank, seen: false };
  return { rank: 0, seen: false };
}

/** Ranks of a suit this player can see: own hand, partner's when declaring or dummy, and played cards. */
function knownRanks(state: PlayerView, suit: Suit): Set<number> {
  const known = new Set<number>();
  const add = (cards: Card[]) => cards.forEach((card) => card.suit === suit && known.add(card.rank));
  add(handOf(state, state.turn));
  if (sideOf(state.turn) === sideOf(state.contract.declarer)) add(handOf(state, partnerOf(state.turn)));
  else if (state.dummyVisible) add(handOf(state, state.dummy));
  add(playedCards(state));
  return known;
}

function thirdHandHigh(state: PlayerView, legal: Card[], partnerCard: Card, led: Suit): Card | null {
  if (partnerCard.rank >= 10) return null;
  const mine = ofSuit(legal, led).sort((a, b) => b.rank - a.rank);
  if (mine.length === 0) return null;
  const found = fourthHandThreat(state, led);
  if (!found) return null; // the fourth hand discards or ruffs; a high card does not help
  const threat = found.rank;
  if (threat < partnerCard.rank) return null; // partner's card already wins
  // Play the lowest card that beats the threat; otherwise force the fourth hand with the top card.
  const beatsThreat = mine.filter((card) => card.rank > threat);
  const pick = beatsThreat.length ? beatsThreat[beatsThreat.length - 1]! : mine[0]!;
  if (pick.rank <= partnerCard.rank) return null;
  const floor = Math.max(partnerCard.rank, pick.rank > threat ? threat : partnerCard.rank);
  return lowestOfSequence(pick, mine, state, floor);
}

/**
 * Third hand when an opponent is winning the trick: win it with a card the fourth hand
 * cannot beat (Q from Q 9 when the J and 10 are out), or take a finesse when only one
 * missing card lies between two of ours (Q from A Q when the K is missing).
 * Null leaves the choice to the usual cheapest winner.
 */
function thirdHandOverOpponent(state: PlayerView, canBeat: Card[], winner: Card, led: Suit): Card | null {
  if (winner.suit !== led) return null;
  const mine = ofSuit(canBeat, led).sort((a, b) => a.rank - b.rank);
  if (mine.length === 0) return null;
  const found = fourthHandThreat(state, led);
  if (!found || found.rank < winner.rank) return null;
  const threat = found.rank;
  const above = mine.filter((card) => card.rank > threat);
  const own = ofSuit(handOf(state, state.turn), led);
  if (above.length === 0) {
    // The visible dummy beats anything we hold: keep the high cards.
    if (found.seen) return lowest(own);
    // The hidden fourth hand may hold the top card. Declarer plays high enough to make it
    // spend that card (the J from K J 8 with the A and Q out), not a spot card it can beat cheaply.
    if (sideOf(state.turn) !== sideOf(state.contract.declarer)) return null;
    const known = knownRanks(state, led);
    const forcing = mine.find((card) => {
      let unseen = 0;
      for (let rank = card.rank + 1; rank <= 14; rank++) if (!known.has(rank)) unseen += 1;
      return unseen <= 2;
    });
    return forcing ? lowestOfSequence(forcing, own, state, winner.rank) : null;
  }
  const top = above[0]!;
  // A finesse only works against the second hand, so not when that hand is the visible dummy.
  const second = state.currentTrick[1]?.seat;
  // Nor when the second hand has shown out of the suit, since it cannot hold the missing card either.
  const secondHidden = !!second && !(second === state.dummy && state.dummyVisible) && !knownVoid(state, second, led);
  if (!found.seen && secondHidden) {
    const known = knownRanks(state, led);
    const below = mine.filter((card) => card.rank < threat);
    const finesse = below[below.length - 1];
    if (finesse) {
      let missing = 0;
      for (let rank = finesse.rank + 1; rank < top.rank; rank++) if (!known.has(rank)) missing += 1;
      const dropInstead =
        PLAY_RULES.playForDrop && sideOf(state.turn) === sideOf(state.contract.declarer) && dropBeatsFinesse(state, led, sideFit(state, led));
      if (missing === 1 && !dropInstead) {
        return lowestOfSequence(finesse, ofSuit(handOf(state, state.turn), led), state, winner.rank);
      }
    }
  }
  return lowestOfSequence(top, ofSuit(handOf(state, state.turn), led), state, threat);
}

/** Cards our side holds or has played in a suit. Only for declarer's side, who sees both hands. */
function sideFit(state: PlayerView, suit: Suit): number {
  const ours = sideOf(state.turn);
  let count = ofSuit(handOf(state, state.turn), suit).length + ofSuit(handOf(state, partnerOf(state.turn)), suit).length;
  for (const trick of [...state.tricks, { cards: state.currentTrick }]) {
    for (const play of trick.cards) if (play.card.suit === suit && sideOf(play.seat) === ours) count += 1;
  }
  return count;
}

/**
 * True when the one honour the opponents still hold above our cards should be dropped,
 * not finessed: a queen or lower with nine cards between the hands, the king with eleven.
 */
function dropBeatsFinesse(state: PlayerView, suit: Suit, fit: number): boolean {
  const known = knownRanks(state, suit);
  const ours = new Set([...handOf(state, state.turn), ...handOf(state, partnerOf(state.turn))].filter((c) => c.suit === suit).map((c) => c.rank));
  const top = Math.max(0, ...ours);
  const missingHonours: number[] = [];
  for (let rank = 11; rank <= top; rank++) if (!known.has(rank)) missingHonours.push(rank);
  if (missingHonours.length !== 1) return false;
  return fit >= (missingHonours[0] === 13 ? 11 : 9);
}

/**
 * Declarer's side in second seat, when partner plays last and holds one card or none in
 * the suit with no trump to ruff: win now with a top card (the A from A Q 8 opposite a
 * singleton), since ducking lets the third hand win cheaply. Taking a free finesse with
 * the Q instead lost IMPs in team matches, so it is not tried. Null leaves second hand low.
 */
function declarerSecondSeat(state: PlayerView, legal: Card[], ledCard: Card, led: Suit): Card | null {
  const mine = ofSuit(legal, led).filter((card) => card.rank > ledCard.rank).sort((a, b) => a.rank - b.rank);
  if (mine.length === 0) return null;
  const partner = handOf(state, partnerOf(state.turn));
  const partnerSuit = ofSuit(partner, led);
  const trump = state.trump;
  if (partnerSuit.length > 1) return null;
  if (partnerSuit.length === 0 && trump && led !== trump && ofSuit(partner, trump).length > 0) return null;
  if (partnerSuit.length === 1 && isMaster(state, partnerSuit[0]!)) return null;
  const master = mine.find((card) => isMaster(state, card));
  return master ? lowestOfSequence(master, ofSuit(handOf(state, state.turn), led), state, ledCard.rank) : null;
}

/** Declarer's side in second seat and out of the suit: partner's top card will win, so keep the trump. */
function partnerTopWins(state: PlayerView, legal: Card[], led: Suit): boolean {
  const trump = state.trump;
  if (!trump || led === trump || legal.some((card) => card.suit === led)) return false;
  if (!legal.some((card) => card.suit !== trump)) return false;
  const partnerSuit = ofSuit(handOf(state, partnerOf(state.turn)), led);
  if (partnerSuit.length === 0 || !isMaster(state, highest(partnerSuit))) return false;
  return !knownVoid(state, nextSeat(state.turn), led);
}

/**
 * With touching cards (K Q, or K J when the queen is gone) the lowest one does the
 * same job. Never goes down to `floor` or below.
 */
function lowestOfSequence(card: Card, mine: Card[], state: PlayerView, floor: number): Card {
  const played = new Set(playedCards(state).filter((c) => c.suit === card.suit).map((c) => c.rank));
  const held = new Set(mine.map((c) => c.rank));
  let best = card;
  for (let rank = card.rank - 1; rank > floor; rank--) {
    if (held.has(rank)) best = mine.find((c) => c.rank === rank)!;
    else if (!played.has(rank)) break;
  }
  return best;
}

/**
 * Second hand low, unless partner cannot hold a card that beats the one led: then the
 * trick goes to the other side unless we take it now (A from A 7 when the J is led
 * and every other diamond is gone).
 */
function secondHandWin(state: PlayerView, legal: Card[], ledCard: Card, led: Suit): Card | null {
  const mine = ofSuit(legal, led).filter((card) => card.rank > ledCard.rank).sort((a, b) => a.rank - b.rank);
  if (mine.length === 0) return null;
  const known = knownRanks(state, led);
  for (let rank = ledCard.rank + 1; rank <= 14; rank++) if (!known.has(rank)) return null; // partner may win it
  const third = nextSeat(state.turn);
  let floor = ledCard.rank;
  if (third === state.dummy && state.dummyVisible) {
    const dummyCards = ofSuit(handOf(state, state.dummy), led);
    if (dummyCards.length) floor = Math.max(floor, highest(dummyCards).rank);
  }
  const pick = mine.find((card) => card.rank > floor);
  return pick ? lowestOfSequence(pick, ofSuit(handOf(state, state.turn), led), state, floor) : null;
}

/** The cheapest card, but never a trump on partner's winning trick when a discard is possible. */
function lowestNoRuff(legal: Card[], led: Suit, trump: Suit | null): Card {
  if (legal.some((card) => card.suit === led)) return lowest(legal);
  const discards = legal.filter((card) => card.suit !== trump);
  return lowest(discards.length ? discards : legal);
}

function nextSeat(seat: Seat): Seat {
  return ({ N: "E", E: "S", S: "W", W: "N" } as const)[seat];
}

function chooseFollow(state: PlayerView, legal: Card[]): Card {
  const trick = state.currentTrick;
  const led = trick[0]!.card.suit;
  const trump = state.trump;
  let winner = trick[0]!;
  for (const play of trick.slice(1)) {
    if (beats(play.card, winner.card, led, trump)) winner = play;
  }
  const partnerWinning = winner.seat === partnerOf(state.turn);
  const declarerSide = sideOf(state.turn) === sideOf(state.contract.declarer);
  const lastToPlay = trick.length === 3;
  const canBeat = legal.filter((card) => beats(card, winner.card, led, trump));

  // Do not play the ace on partner's king when the king is already the highest card out.
  if (partnerWinning && declarerSide && !unsafeWinner(state, winner.card, led)) return because("partner-winning", noRuffOrDiscard(state, legal, led));
  if (partnerWinning && !declarerSide) {
    // Third hand high: partner led a spot card and the last hand may still beat it.
    if (trick.length === 2) {
      const high = thirdHandHigh(state, legal, winner.card, led);
      if (high) return because("third-hand-high", high);
    }
    return because("partner-winning", noRuffOrDiscard(state, legal, led));
  }
  if (lastToPlay) return because("last-hand", canBeat.length ? cheapestWinner(canBeat, led, trump, winner.card) : lowOrDiscard(state, legal, led));
  if (trick.length === 2 && canBeat.length) {
    return because("third-hand", thirdHandOverOpponent(state, canBeat, winner.card, led) ?? cheapestWinner(canBeat, led, trump, winner.card));
  }
  if (trick.length === 1 && !declarerSide) {
    if (PLAY_RULES.secondHandRuff) {
      const ruff = secondHandRuff(state, legal, winner.card, led);
      if (ruff) return because("second-hand-ruff", ruff);
    }
    const win = secondHandWin(state, legal, winner.card, led);
    return because("second-hand", win ?? lowOrDiscard(state, legal, led));
  }

  // A hold-up is second hand low too: saying more would show the ace still held.
  if (declarerSide && trick.length === 1 && shouldHoldUp(state, legal, led)) return because("second-hand", lowest(legal));
  if (declarerSide && trick.length === 1 && PLAY_RULES.letPartnerWin && partnerTopWins(state, legal, led)) {
    return because("let-partner-win", bestDiscard(state, legal.filter((card) => card.suit !== trump)));
  }
  if (declarerSide && trick.length === 1 && PLAY_RULES.declarerSecondSeat) {
    const pick = declarerSecondSeat(state, legal, winner.card, led);
    if (pick) return because("declarer-second-win", pick);
  }
  if (declarerSide && canBeat.length) {
    const cheap = cheapestWinner(canBeat, led, trump, winner.card);
    const honorLead = winner.card.rank >= 12;
    if (cheap.suit === trump || cheap.rank <= winner.card.rank + 2 || (honorLead && cheap.rank >= 13)) return because("win-cheaply", cheap);
  }
  return because(trick.length === 1 ? "second-hand" : "third-hand", lowOrDiscard(state, legal, led));
}

/** Partner is winning: follow low, and never trump it when a discard is possible. */
function noRuffOrDiscard(state: PlayerView, legal: Card[], led: Suit): Card {
  if (legal.some((card) => card.suit === led) || !PLAY_RULES.smartDiscard) return lowestNoRuff(legal, led, state.trump);
  const discards = legal.filter((card) => card.suit !== state.trump);
  return discards.length ? bestDiscard(state, discards) : lowest(legal);
}

/**
 * Chooses a legal card for the seat about to play.
 * Declarer may use dummy. Defenders see dummy only after the opening lead,
 * and never see the closed hands.
 */
export function chooseCard(state: PlayerView, partnerSuitHint: Suit | null = null): Card {
  reason = "rule";
  const seat = state.turn;
  const legal = legalPlays(state, seat);
  if (legal.length === 0) throw new Error("no legal card");
  if (legal.length === 1) return because("forced", legal[0]!);
  const chosen = chooseCardUnchecked(state, legal, partnerSuitHint);
  if (legal.some((card) => card.suit === chosen.suit && card.rank === chosen.rank)) return chosen;
  return because("rule", legal[0]!);
}

/** The same card as chooseCard, with the short reason for it. */
export function chooseCardWithReason(state: PlayerView, partnerSuitHint: Suit | null = null): { card: Card; reason: PlayReason } {
  const card = chooseCard(state, partnerSuitHint);
  return { card, reason };
}

function chooseCardUnchecked(state: PlayerView, legal: Card[], partnerSuitHint: Suit | null): Card {
  const seat = state.turn;

  const declarer = state.contract.declarer;
  const onDeclarerSide = sideOf(seat) === sideOf(declarer);
  const dummyKnown = state.dummyVisible;
  const otherHand =
    onDeclarerSide
      ? handOf(state, seat === declarer ? state.dummy : declarer)
      : dummyKnown
        ? handOf(state, state.dummy)
        : [];

  if (state.currentTrick.length === 0) {
    if (!onDeclarerSide && partnerSuitHint) {
      const hinted = legal.filter((card) => card.suit === partnerSuitHint);
      if (hinted.length && state.tricks.length === 0) {
        return because("lead-partner-suit", PLAY_RULES.leadPartnerSuit ? leadInPartnersSuit(hinted, state.trump) : lowest(hinted));
      }
    }
    const seatHand = handOf(state, seat);
    return chooseLead(state, seatHand, otherHand);
  }
  return chooseFollow(state, legal);
}
