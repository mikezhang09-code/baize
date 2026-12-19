import { SEATS, type AuctionState, type Card, type Contract, type DealScore, type PlayState, type RubberState, type Seat, type Side } from "../engine/types";
import type { OnlineHistoryRow, TableView } from "./protocol";

/**
 * The page always draws its own player at the bottom, as South, so every view from the
 * server is turned round the table before it is drawn: the player's seat becomes S,
 * their partner N, and for a player sitting East or West the two sides swap names.
 * Labels still print the real compass seats.
 */
export interface Turn {
  /** Real seat to the seat it is drawn at. */
  toScreen: Record<Seat, Seat>;
  /** Seat drawn on screen to the real seat. */
  toTable: Record<Seat, Seat>;
  /** The player sits East or West, so their side is drawn as NS. */
  swap: boolean;
}

export function turnFor(you: Seat | null): Turn {
  const shift = you ? (SEATS.indexOf("S") - SEATS.indexOf(you) + 4) % 4 : 0;
  const toScreen = {} as Record<Seat, Seat>;
  const toTable = {} as Record<Seat, Seat>;
  SEATS.forEach((seat, i) => {
    const drawn = SEATS[(i + shift) % 4]!;
    toScreen[seat] = drawn;
    toTable[drawn] = seat;
  });
  return { toScreen, toTable, swap: shift % 2 === 1 };
}

function side(turn: Turn, value: Side): Side {
  return turn.swap ? (value === "NS" ? "EW" : "NS") : value;
}

function pair<T>(turn: Turn, value: Record<Side, T>): Record<Side, T> {
  return turn.swap ? { NS: value.EW, EW: value.NS } : { ...value };
}

function bySeat<T>(turn: Turn, value: Record<Seat, T>): Record<Seat, T> {
  const out = {} as Record<Seat, T>;
  for (const seat of SEATS) out[turn.toScreen[seat]] = value[seat];
  return out;
}

function contract(turn: Turn, value: Contract): Contract {
  return { ...value, declarer: turn.toScreen[value.declarer] };
}

export function turnAuction(turn: Turn, auction: AuctionState): AuctionState {
  return {
    ...auction,
    dealer: turn.toScreen[auction.dealer],
    calls: auction.calls.map((entry) => ({ seat: turn.toScreen[entry.seat], call: entry.call })),
  };
}

export function turnPlay(turn: Turn, play: PlayState): PlayState {
  const s = turn.toScreen;
  return {
    ...play,
    contract: contract(turn, play.contract),
    hands: bySeat(turn, play.hands),
    turn: s[play.turn],
    leader: s[play.leader],
    openingLeader: s[play.openingLeader],
    currentTrick: play.currentTrick.map((t) => ({ seat: s[t.seat], card: t.card })),
    tricks: play.tricks.map((trick) => ({ winner: s[trick.winner], cards: trick.cards.map((t) => ({ seat: s[t.seat], card: t.card })) })),
    tricksWon: bySeat(turn, play.tricksWon),
    dummy: s[play.dummy],
  };
}

export function turnScore(turn: Turn, score: DealScore): DealScore {
  return {
    ...score,
    contract: score.contract ? contract(turn, score.contract) : null,
    below: pair(turn, score.below),
    above: pair(turn, score.above),
    honors: score.honors ? { ...score.honors, side: side(turn, score.honors.side) } : null,
    declaringSide: score.declaringSide ? side(turn, score.declaringSide) : null,
  };
}

export function turnRubber(turn: Turn, rubber: RubberState): RubberState {
  return {
    ...rubber,
    dealer: turn.toScreen[rubber.dealer],
    nsGames: turn.swap ? rubber.ewGames : rubber.nsGames,
    ewGames: turn.swap ? rubber.nsGames : rubber.ewGames,
    above: pair(turn, rubber.above),
    below: pair(turn, rubber.below),
    banked: pair(turn, rubber.banked),
    winner: rubber.winner ? side(turn, rubber.winner) : null,
  };
}

export function turnHistory(turn: Turn, row: OnlineHistoryRow): OnlineHistoryRow {
  return { ...row, dealer: turn.toScreen[row.dealer], ns: turn.swap ? row.ew : row.ns, ew: turn.swap ? row.ns : row.ew };
}

export interface ScreenView {
  rubber: RubberState | null;
  history: OnlineHistoryRow[];
  hands: Record<Seat, Card[]> | null;
  auction: AuctionState | null;
  play: PlayState | null;
  score: DealScore | null;
  vulAtDeal: Record<Side, boolean> | null;
}

/** The whole view turned so the viewer is South. */
export function toScreen(view: TableView): ScreenView {
  const turn = turnFor(view.you);
  return {
    rubber: view.rubber ? turnRubber(turn, view.rubber) : null,
    history: view.history.map((row) => turnHistory(turn, row)),
    hands: view.hands ? bySeat(turn, view.hands) : null,
    auction: view.auction ? turnAuction(turn, view.auction) : null,
    play: view.play ? turnPlay(turn, view.play) : null,
    score: view.score ? turnScore(turn, view.score) : null,
    vulAtDeal: view.vulAtDeal ? pair(turn, view.vulAtDeal) : null,
  };
}
