/** Seats are compass positions. Clockwise order is N → E → S → W. */
export const SEATS = ["N", "E", "S", "W"] as const;
export type Seat = (typeof SEATS)[number];

export type Side = "NS" | "EW";

/** Suit order is the order used in the auction: clubs up to spades. */
export const SUITS = ["C", "D", "H", "S"] as const;
export type Suit = (typeof SUITS)[number];

export const STRAINS = ["C", "D", "H", "S", "NT"] as const;
export type Strain = (typeof STRAINS)[number];

/** 2–10 spot ranks, 11 jack, 12 queen, 13 king, 14 ace. */
export type Rank = number;

export interface Card {
  suit: Suit;
  rank: Rank;
}

export interface Bid {
  type: "bid";
  level: number;
  strain: Strain;
}

export type Call = { type: "pass" } | { type: "double" } | { type: "redouble" } | Bid;

export interface AuctionCall {
  seat: Seat;
  call: Call;
}

export interface AuctionState {
  dealer: Seat;
  calls: AuctionCall[];
  finished: boolean;
  passedOut: boolean;
}

/** Final contract after a completed auction that was not passed out. */
export interface Contract {
  level: number;
  strain: Strain;
  declarer: Seat;
  multiplier: 1 | 2 | 4;
}

export interface TrickCard {
  seat: Seat;
  card: Card;
}

export interface CompletedTrick {
  winner: Seat;
  cards: TrickCard[];
}

export interface PlayState {
  contract: Contract;
  hands: Record<Seat, Card[]>;
  trump: Suit | null;
  turn: Seat;
  leader: Seat;
  openingLeader: Seat;
  currentTrick: TrickCard[];
  tricks: CompletedTrick[];
  tricksWon: Record<Seat, number>;
  dummy: Seat;
  /** Becomes true once the opening lead is on the table. */
  dummyVisible: boolean;
  finished: boolean;
}

/**
 * The play as one player sees it: the whole public record, but only the hands that
 * player may look at. Robots decide from this, so a closed hand cannot leak in.
 */
export interface PlayerView extends Omit<PlayState, "hands"> {
  /** The player making the decision: declarer when it is dummy's turn. */
  viewer: Seat;
  /** Own hand, plus dummy once it is faced, or partner's hand when declaring. */
  hands: Partial<Record<Seat, Card[]>>;
}

export interface HonorAward {
  side: Side;
  points: 100 | 150;
  reason: string;
}

/** One deal scored at rubber bridge. Points are not yet written on the rubber pad. */
export interface DealScore {
  contract: Contract | null;
  tricksWonByDeclarer: number;
  made: boolean;
  /** Below-the-line trick score, only for the declaring side, 0 if defeated or passed out. */
  below: Record<Side, number>;
  /** Above-the-line: penalties, overtricks, slam, insult bonus, honors. */
  above: Record<Side, number>;
  honors: HonorAward | null;
  resultText: string;
  /** True when this deal's trick score, added to the current partscore, completes a game. */
  completesGame: boolean;
  declaringSide: Side | null;
}

export interface RubberState {
  seed: number;
  /** Dealer of the next deal. */
  dealer: Seat;
  nsGames: number;
  ewGames: number;
  above: Record<Side, number>;
  /** Partscore toward the current game. Cleared when a line is drawn. */
  below: Record<Side, number>;
  /** Trick scores frozen under previous game lines. They still count in the total. */
  banked: Record<Side, number>;
  dealNumber: number;
  rubberOver: boolean;
  abandoned: boolean;
  winner: Side | null;
}
