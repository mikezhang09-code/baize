import { copyHands, leftOf, partnerOf, sameCard, sideOf } from "./cards";
import type { Card, Contract, PlayerView, PlayState, Seat, Suit, TrickCard } from "./types";

export function startPlay(contract: Contract, hands: Record<Seat, Card[]>): PlayState {
  const openingLeader = leftOf(contract.declarer);
  return {
    contract,
    hands: copyHands(hands),
    trump: contract.strain === "NT" ? null : contract.strain,
    turn: openingLeader,
    leader: openingLeader,
    openingLeader,
    currentTrick: [],
    tricks: [],
    tricksWon: { N: 0, E: 0, S: 0, W: 0 },
    dummy: partnerOf(contract.declarer),
    dummyVisible: false,
    finished: false,
  };
}

/**
 * What the player about to act may see: their own hand, and dummy once the opening
 * lead is on the table. Declarer decides for dummy, so on dummy's turn the viewer is
 * declarer.
 */
export function playerView(state: PlayState): PlayerView {
  const declarer = state.contract.declarer;
  const viewer = state.turn === state.dummy ? declarer : state.turn;
  const hands: Partial<Record<Seat, Card[]>> = { [viewer]: [...state.hands[viewer]] };
  if (state.dummyVisible) hands[state.dummy] = [...state.hands[state.dummy]];
  return { ...state, viewer, hands };
}

export function legalPlays(state: PlayState | PlayerView, seat: Seat = state.turn): Card[] {
  const hand = state.hands[seat];
  if (!hand) throw new Error(`${seat}'s hand is not visible here`);
  if (state.currentTrick.length === 0) return [...hand];
  const led = state.currentTrick[0]!.card.suit;
  const followers = hand.filter((card) => card.suit === led);
  return followers.length > 0 ? followers : [...hand];
}

/**
 * A card beats another on the current trick when it is a higher trump,
 * or, if no trump is involved, a higher card of the suit led.
 * Discards never win.
 */
export function beats(card: Card, other: Card, led: Suit, trump: Suit | null): boolean {
  const power = (candidate: Card): number => {
    if (trump && candidate.suit === trump) return 100 + candidate.rank;
    if (candidate.suit === led) return candidate.rank;
    return -1;
  };
  return power(card) > power(other);
}

export function trickWinner(trick: TrickCard[], trump: Suit | null): Seat {
  if (trick.length === 0) throw new Error("empty trick");
  const led = trick[0]!.card.suit;
  let best = 0;
  for (let i = 1; i < trick.length; i++) {
    if (beats(trick[i]!.card, trick[best]!.card, led, trump)) best = i;
  }
  return trick[best]!.seat;
}

export function applyPlay(state: PlayState, card: Card): PlayState {
  if (state.finished) throw new Error("play is already finished");
  const seat = state.turn;
  if (!legalPlays(state, seat).some((candidate) => sameCard(candidate, card))) {
    throw new Error("illegal play");
  }
  const hands = copyHands(state.hands);
  hands[seat] = hands[seat].filter((candidate) => !sameCard(candidate, card));
  const currentTrick = [...state.currentTrick, { seat, card }];
  const dummyVisible = true;

  if (currentTrick.length < 4) {
    return {
      ...state,
      hands,
      currentTrick,
      turn: leftOf(seat),
      dummyVisible,
    };
  }

  const winner = trickWinner(currentTrick, state.trump);
  const tricks = [...state.tricks, { winner, cards: currentTrick }];
  const tricksWon = { ...state.tricksWon, [winner]: state.tricksWon[winner] + 1 };
  return {
    ...state,
    hands,
    currentTrick: [],
    tricks,
    tricksWon,
    turn: winner,
    leader: winner,
    dummyVisible,
    finished: tricks.length === 13,
  };
}

export function tricksForSide(state: PlayState, seat: Seat): number {
  const side = sideOf(seat);
  return (Object.keys(state.tricksWon) as Seat[]).reduce((sum, candidate) => {
    return sideOf(candidate) === side ? sum + state.tricksWon[candidate] : sum;
  }, 0);
}

export function declarerTrickCount(state: PlayState): number {
  return tricksForSide(state, state.contract.declarer);
}
