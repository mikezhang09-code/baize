import type { WhyLog } from "../engine/ai/why";
import type { AuctionState, Call, Card, DealScore, PlayState, RubberState, Seat, Side } from "../engine/types";

/**
 * What the game server and the page say to each other at a table shared online.
 * The server keeps the deal; each player is sent only what their seat may see.
 */

export type OnlinePhase = "lobby" | "shuffle" | "bid" | "play" | "resolve" | "result" | "done";

export interface SeatInfo {
  seat: Seat;
  /** The player's nickname, or null when a robot has the seat. */
  name: string | null;
  /** A player who has the seat but whose page is not connected just now. */
  away: boolean;
  /** A robot is playing for an away player until they come back. */
  covered: boolean;
  /** Someone who picked this seat during a deal and sits here when the next deal starts. */
  next?: string | null;
}

/** One player asking another to change seats with them, between deals. */
export interface SeatOffer {
  from: Seat;
  to: Seat;
}

/** Players change seats only between deals, so nobody sees two hands of one deal. */
export function seatsCanMove(phase: OnlinePhase): boolean {
  return phase === "lobby" || phase === "result" || phase === "done";
}

export interface OnlineHistoryRow {
  deal: number;
  dealer: Seat;
  text: string;
  ns: number;
  ew: number;
  game: boolean;
}

/** A past deal the table is playing again, from a chosen call or card. It never counts in the rubber. */
export interface TablePractice {
  /** The record being played again, from the table's past deals. */
  deal: string;
  rubber: number;
  dealNumber: number;
  /** Calls and cards kept from the original before the table took over. */
  step: number;
  /** Calls in the original auction, to word where play restarted. */
  calls: number;
  /** The original result, to compare with. */
  original: string;
}

/**
 * One player asks the table to play a past deal again, or to stop a practice deal
 * early. Every other player in a seat with their page open has to agree.
 */
export interface TableRequest {
  kind: "practice" | "stop";
  by: Seat;
  name: string;
  /** For a practice request: which deal and from where. */
  deal?: string;
  rubber?: number;
  dealNumber?: number;
  step?: number;
  calls?: number;
  /** Seats that still have to agree. */
  waiting: Seat[];
}

/** A table plays a past deal again only between deals, so nobody loses a hand in progress. */
export function practiceCanStart(phase: OnlinePhase): boolean {
  return phase === "result" || phase === "done";
}

export interface TableView {
  id: string;
  /** Goes up with every change, so a page can drop an older view that arrives late. */
  version: number;
  /** The seat this view was made for, or null for someone watching. */
  you: Seat | null;
  phase: OnlinePhase;
  seats: SeatInfo[];
  /** The rubber, with its seed blanked: the seed would reveal every hand. */
  rubber: RubberState | null;
  history: OnlineHistoryRow[];
  /**
   * The cards as dealt. A hand the viewer may not see holds blank cards (rank 0), so
   * only its length is known. All four are shown once the deal is over.
   */
  hands: Record<Seat, Card[]> | null;
  auction: AuctionState | null;
  /** The play, with the same blanking of closed hands. */
  play: PlayState | null;
  score: DealScore | null;
  vulAtDeal: Record<Side, boolean> | null;
  /**
   * Why each robot made its calls and cards this deal, for the "Why?" note. A reason is
   * added only once its call or card is public, and never names a hidden card.
   */
  whys?: WhyLog | null;
  /** Shown to everyone for a few seconds, such as a player joining or leaving. */
  notice: string | null;
  /** Sent to a page that polls when the table has had no play for a long while: stop and offer Continue. */
  resting?: boolean;
  /** The seat this viewer picked during a deal, to take when the next deal starts. */
  pending?: Seat | null;
  /** Open requests to change seats. */
  offers?: SeatOffer[];
  /** How many finished deals the table keeps to replay. They are read with their own request. */
  deals?: number;
  /** Set while the table plays a past deal again. */
  practice?: TablePractice | null;
  /** A request that waits for the other players to agree. */
  request?: TableRequest | null;
}

/** Who sits where, for the page that is about to join, before it has a seat. */
export interface SeatsPeek {
  id: string;
  phase: OnlinePhase;
  seats: SeatInfo[];
}

export type TableAction =
  | { type: "start" }
  | { type: "call"; call: Call }
  | { type: "card"; card: Card }
  | { type: "next" }
  | { type: "new" }
  | { type: "end" }
  | { type: "sit"; seat: Seat }
  | { type: "swap"; seat: Seat }
  | { type: "swap-answer"; seat: Seat; accept: boolean }
  | { type: "leave" }
  | { type: "practice"; deal: string; step: number }
  | { type: "practice-answer"; accept: boolean }
  | { type: "practice-stop" };

export interface JoinRequest {
  name: string;
  seat?: Seat;
  /** A token from an earlier visit takes the same seat back. */
  token?: string;
}

export interface JoinReply {
  id: string;
  token: string;
  seat: Seat | null;
  /** Joined during a deal: the seat saved for when the next deal starts. */
  pending?: Seat | null;
}

/** A card the viewer may not see. Only the number of such cards matters. */
export const HIDDEN_CARD: Card = { suit: "C", rank: 0 };

export function isHidden(card: Card): boolean {
  return card.rank === 0;
}

export const MAX_NAME = 20;

/** Trim a nickname and keep it short and printable. */
export function cleanName(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.replace(/[\u0000-\u001f\u007f<>]/g, "").trim().slice(0, MAX_NAME).trim();
}
