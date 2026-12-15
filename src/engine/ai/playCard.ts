import { partnerOf, sideOf } from "../cards";
import { beats, legalPlays } from "../play";
import type { Card, PlayState, Suit } from "../types";

function lowest(cards: Card[]): Card {
  return [...cards].sort((a, b) => a.rank - b.rank || a.suit.localeCompare(b.suit))[0]!;
}

function highest(cards: Card[]): Card {
  return [...cards].sort((a, b) => b.rank - a.rank || b.suit.localeCompare(a.suit))[0]!;
}

function ofSuit(cards: Card[], suit: Suit): Card[] {
  return cards.filter((card) => card.suit === suit);
}

function partnerBidsFromAuction(): Suit | null {
  return null;
}

function sequenceTop(cards: Card[]): Card | null {
  const ordered = [...cards].sort((a, b) => b.rank - a.rank);
  if (ordered.length >= 2 && ordered[0]!.rank === ordered[1]!.rank + 1 && ordered[0]!.rank >= 12) {
    return ordered[0]!;
  }
  if (
    ordered.length >= 3 &&
    ordered[0]!.rank >= 13 &&
    ordered[0]!.rank === ordered[1]!.rank + 1 &&
    ordered[1]!.rank === ordered[2]!.rank + 1
  ) {
    return ordered[0]!;
  }
  return null;
}

function fourthBest(cards: Card[]): Card {
  const ordered = [...cards].sort((a, b) => b.rank - a.rank);
  return ordered[Math.min(3, ordered.length - 1)]!;
}

function playedCards(state: PlayState): Card[] {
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
    if (!beaten) return top;
  }
  return null;
}

function chooseLead(state: PlayState, seatHand: Card[], otherHand: Card[]): Card {
  const trump = state.trump;
  const declarerSide = sideOf(state.contract.declarer) === sideOf(state.turn);
  const legal = legalPlays(state);
  const opening = state.tricks.length === 0 && state.currentTrick.length === 0;

  if (declarerSide && !opening) {
    const played = playedCards(state);
    if (trump) {
      const myTrumps = ofSuit(seatHand, trump);
      const partnerTrumps = ofSuit(otherHand, trump);
      const playedTrumps = played.filter((card) => card.suit === trump).length;
      const outstanding = 13 - myTrumps.length - partnerTrumps.length - playedTrumps;
      if (myTrumps.length > 0 && outstanding > 0 && myTrumps.length + partnerTrumps.length >= outstanding) {
        return lowest(myTrumps);
      }
    }
    const toward = leadTowardTenace(seatHand, otherHand, trump);
    if (toward && legal.some((card) => card.suit === toward.suit && card.rank === toward.rank)) return toward;
    const cash = cashingLead(seatHand, otherHand, played, trump);
    if (cash) return cash;
  }

  if (!declarerSide && opening) {
    const suits = (["S", "H", "D", "C"] as Suit[]).filter((suit) => suit !== trump && ofSuit(seatHand, suit).length > 0);
    suits.sort((a, b) => ofSuit(seatHand, b).length - ofSuit(seatHand, a).length);
    if (!trump) {
      const suit = suits[0];
      if (suit) {
        const cards = ofSuit(seatHand, suit);
        return sequenceTop(cards) ?? (cards.length >= 4 ? fourthBest(cards) : highest(cards));
      }
    } else {
      for (const suit of suits) {
        const cards = ofSuit(seatHand, suit);
        const top = sequenceTop(cards);
        if (top) return top;
        if (cards.length === 1) return cards[0]!;
      }
      const suit = suits[0];
      if (suit) {
        const cards = ofSuit(seatHand, suit);
        return cards.length >= 4 ? fourthBest(cards) : lowest(cards);
      }
      const trumps = ofSuit(seatHand, trump);
      if (trumps.length) return lowest(trumps);
    }
  }

  if (!declarerSide) {
    const suits = (["S", "H", "D", "C"] as Suit[]).filter((suit) => suit !== trump);
    suits.sort((a, b) => ofSuit(seatHand, b).length - ofSuit(seatHand, a).length);
    for (const suit of suits) {
      const cards = ofSuit(seatHand, suit);
      if (cards.length) return sequenceTop(cards) ?? lowest(cards);
    }
  }

  return lowest(legal);
}

function chooseFollow(state: PlayState, legal: Card[]): Card {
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

  if (partnerWinning && !declarerSide) return lowest(legal);
  if (lastToPlay) return canBeat.length ? cheapestWinner(canBeat, led, trump, winner.card) : lowest(legal);
  if (trick.length === 2 && canBeat.length) return cheapestWinner(canBeat, led, trump, winner.card);
  if (trick.length === 1 && !declarerSide) return lowest(legal);
  if (declarerSide && canBeat.length && winner.card.rank < 12) {
    const cheap = cheapestWinner(canBeat, led, trump, winner.card);
    if (cheap.rank <= winner.card.rank + 2 || cheap.suit === trump) return cheap;
  }
  return lowest(legal);
}

/**
 * Chooses a legal card for the seat about to play.
 * Declarer may use dummy. Defenders see dummy only after the opening lead,
 * and never see the closed hands.
 */
export function chooseCard(state: PlayState, partnerSuitHint: Suit | null = partnerBidsFromAuction()): Card {
  const seat = state.turn;
  const legal = legalPlays(state, seat);
  if (legal.length === 0) throw new Error("no legal card");
  if (legal.length === 1) return legal[0]!;
  const chosen = chooseCardUnchecked(state, legal, partnerSuitHint);
  if (legal.some((card) => card.suit === chosen.suit && card.rank === chosen.rank)) return chosen;
  return legal[0]!;
}

function chooseCardUnchecked(state: PlayState, legal: Card[], partnerSuitHint: Suit | null): Card {
  const seat = state.turn;

  const declarer = state.contract.declarer;
  const onDeclarerSide = sideOf(seat) === sideOf(declarer);
  const dummyKnown = state.dummyVisible;
  const otherHand =
    onDeclarerSide
      ? state.hands[seat === declarer ? state.dummy : declarer]
      : dummyKnown
        ? state.hands[state.dummy]
        : [];

  if (state.currentTrick.length === 0) {
    if (!onDeclarerSide && partnerSuitHint) {
      const hinted = legal.filter((card) => card.suit === partnerSuitHint);
      if (hinted.length && state.tricks.length === 0) return lowest(hinted);
    }
    const seatHand = state.hands[seat];
    return chooseLead(state, seatHand, otherHand);
  }
  return chooseFollow(state, legal);
}
