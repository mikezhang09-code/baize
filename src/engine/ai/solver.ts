import { SEATS, SUITS, type Card, type Seat, type Suit, type TrickCard } from "../types";

/**
 * Exact double-dummy solver: with every hand known, the number of tricks
 * North-South take from here on with best play by all four players.
 *
 * Alpha-beta search over cards held as one 13-bit mask per seat and suit
 * (bit r-2 for rank r). Touching cards in one hand are searched once, and
 * positions at the start of a trick are cached with their bounds. A node
 * budget keeps the browser responsive: past it the solver gives up and
 * returns null so the caller can fall back to its rules.
 */

export interface SolverPosition {
  hands: Record<Seat, Card[]>;
  trump: Suit | null;
  /** The seat to play next. */
  turn: Seat;
  /** Cards already on the table in the trick under way, in order. */
  currentTrick: TrickCard[];
}

class OutOfBudget extends Error {}

const SUIT_INDEX: Record<Suit, number> = { C: 0, D: 1, H: 2, S: 3 };

export class Solver {
  private readonly hands = new Int32Array(16);
  private readonly trickSeat = [0, 0, 0, 0];
  private readonly trickSuit = [0, 0, 0, 0];
  private readonly trickRank = [0, 0, 0, 0];
  private trickLen = 0;
  private turn = 0;
  private readonly trump: number;
  private readonly lower = new Map<string, number>();
  private readonly upper = new Map<string, number>();
  private nodes = 0;
  private budget = 0;

  constructor(position: SolverPosition) {
    for (const seat of SEATS) {
      for (const card of position.hands[seat]) this.hands[seatIdx(seat) * 4 + SUIT_INDEX[card.suit]] |= 1 << (card.rank - 2);
    }
    this.trump = position.trump ? SUIT_INDEX[position.trump] : -1;
    this.turn = seatIdx(position.turn);
    position.currentTrick.forEach((play, i) => {
      this.trickSeat[i] = seatIdx(play.seat);
      this.trickSuit[i] = SUIT_INDEX[play.card.suit];
      this.trickRank[i] = play.card.rank;
    });
    this.trickLen = position.currentTrick.length;
  }

  /** Nodes searched so far, across every call on this solver. */
  get searched(): number {
    return this.nodes;
  }

  /** North-South tricks from here, or null if the budget runs out. */
  solve(maxNodes = 2_000_000): number | null {
    this.budget = this.nodes + maxNodes;
    try {
      return this.search(-1, 14);
    } catch (error) {
      if (error instanceof OutOfBudget) return null;
      throw error;
    }
  }

  /**
   * North-South tricks from here after each legal card the player to move could
   * play, keyed by "S14" style card keys. Null if the budget runs out.
   */
  solveEach(maxNodes = 2_000_000): Map<string, number> | null {
    this.budget = this.nodes + maxNodes;
    const seat = this.turn;
    const out = new Map<string, number>();
    try {
      for (const group of this.moveGroups(seat)) {
        const value = this.tryMove(seat, group.suit, group.rank, -1, 14);
        for (const rank of group.members) out.set(`${SUITS[group.suit]}${rank}`, value);
      }
    } catch (error) {
      if (error instanceof OutOfBudget) return null;
      throw error;
    }
    return out;
  }

  private search(alpha: number, beta: number): number {
    if (++this.nodes > this.budget) throw new OutOfBudget();
    let key = "";
    const startAlpha = alpha;
    const startBeta = beta;
    if (this.trickLen === 0) {
      let cards = 0;
      for (let i = 0; i < 16; i++) cards += popcount(this.hands[i]!);
      const left = cards >> 2;
      if (left === 0) return 0;
      key = `${this.hands.join(",")}:${this.turn}`;
      const lo = this.lower.get(key) ?? 0;
      const hi = this.upper.get(key) ?? left;
      if (lo === hi || lo >= beta) return lo;
      if (hi <= alpha) return hi;
      if (lo > alpha) alpha = lo;
      if (hi < beta) beta = hi;
    }

    const seat = this.turn;
    const maximizing = (seat & 1) === 0;
    let best = maximizing ? -1 : 99;
    for (const move of this.orderedMoves(seat)) {
      const value = this.tryMove(seat, move.suit, move.rank, alpha, beta);
      if (maximizing) {
        if (value > best) best = value;
        if (best > alpha) alpha = best;
      } else {
        if (value < best) best = value;
        if (best < beta) beta = best;
      }
      if (alpha >= beta) break;
    }

    if (key) {
      if (best > startAlpha) this.lower.set(key, Math.max(this.lower.get(key) ?? 0, best));
      if (best < startBeta) this.upper.set(key, Math.min(this.upper.get(key) ?? 13, best));
    }
    return best;
  }

  /** Play a card, search the rest, and take the card back. */
  private tryMove(seat: number, suit: number, rank: number, alpha: number, beta: number): number {
    const bit = 1 << (rank - 2);
    this.hands[seat * 4 + suit] &= ~bit;
    const at = this.trickLen;
    this.trickSeat[at] = seat;
    this.trickSuit[at] = suit;
    this.trickRank[at] = rank;
    this.trickLen = at + 1;
    let value: number;
    if (this.trickLen === 4) {
      const winner = this.winner();
      const gain = (winner & 1) === 0 ? 1 : 0;
      const saved = [...this.trickSeat, ...this.trickSuit, ...this.trickRank];
      this.trickLen = 0;
      this.turn = winner;
      value = gain + this.search(alpha - gain, beta - gain);
      for (let i = 0; i < 4; i++) {
        this.trickSeat[i] = saved[i]!;
        this.trickSuit[i] = saved[4 + i]!;
        this.trickRank[i] = saved[8 + i]!;
      }
    } else {
      this.turn = (seat + 1) & 3;
      value = this.search(alpha, beta);
    }
    this.trickLen = at;
    this.turn = seat;
    this.hands[seat * 4 + suit] |= bit;
    return value;
  }

  private winner(): number {
    let best = 0;
    for (let i = 1; i < this.trickLen; i++) if (this.beats(i, best)) best = i;
    return this.trickSeat[best]!;
  }

  private beats(i: number, j: number): boolean {
    const power = (k: number) => {
      if (this.trickSuit[k] === this.trump) return 100 + this.trickRank[k]!;
      if (this.trickSuit[k] === this.trickSuit[0]) return this.trickRank[k]!;
      return -1;
    };
    return power(i) > power(j);
  }

  /** Legal cards, with touching cards in one hand grouped as one move. */
  private moveGroups(seat: number): { suit: number; rank: number; members: number[] }[] {
    const led = this.trickLen > 0 ? this.trickSuit[0]! : -1;
    const suits = led >= 0 && this.hands[seat * 4 + led] !== 0 ? [led] : [0, 1, 2, 3];
    const groups: { suit: number; rank: number; members: number[] }[] = [];
    for (const suit of suits) {
      const mask = this.hands[seat * 4 + suit]!;
      if (mask === 0) continue;
      let live = 0;
      for (let s = 0; s < 4; s++) live |= this.hands[s * 4 + suit]!;
      for (let i = 0; i < this.trickLen; i++) if (this.trickSuit[i] === suit) live |= 1 << (this.trickRank[i]! - 2);
      let previous = -1;
      for (let bit = 12; bit >= 0; bit--) {
        if (!(mask & (1 << bit))) continue;
        const between = previous < 0 ? 0 : ((1 << previous) - 1) & ~((1 << (bit + 1)) - 1);
        const group = groups[groups.length - 1];
        if (previous >= 0 && (live & between) === 0 && group && group.suit === suit) {
          group.members.push(bit + 2);
          group.rank = bit + 2;
        } else {
          groups.push({ suit, rank: bit + 2, members: [bit + 2] });
        }
        previous = bit;
      }
    }
    return groups;
  }

  /** Moves in an order that finds cut-offs early: cheap winners, then low cards. */
  private orderedMoves(seat: number): { suit: number; rank: number }[] {
    const groups = this.moveGroups(seat);
    if (this.trickLen === 0) {
      return groups.map((g) => ({ suit: g.suit, rank: g.members[0]!, score: g.members[0]! })).sort((a, b) => b.score - a.score);
    }
    let bestIdx = 0;
    for (let i = 1; i < this.trickLen; i++) if (this.beats(i, bestIdx)) bestIdx = i;
    const partnerWinning = (this.trickSeat[bestIdx]! & 1) === (seat & 1);
    const at = this.trickLen;
    const scored = groups.map((g) => {
      const rank = g.members[g.members.length - 1]!;
      this.trickSeat[at] = seat;
      this.trickSuit[at] = g.suit;
      this.trickRank[at] = rank;
      const wins = this.beats(at, bestIdx);
      let score: number;
      if (partnerWinning) score = (g.suit === this.trump && this.trickSuit[0] !== this.trump ? 0 : 60) - rank;
      else if (wins) score = 100 - rank;
      else score = 40 - rank;
      return { suit: g.suit, rank, score };
    });
    return scored.sort((a, b) => b.score - a.score);
  }
}

function seatIdx(seat: Seat): number {
  return SEATS.indexOf(seat);
}

function popcount(value: number): number {
  let count = 0;
  while (value) {
    value &= value - 1;
    count++;
  }
  return count;
}
