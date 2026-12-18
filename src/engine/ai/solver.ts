import { SEATS, SUITS, type Card, type Seat, type Suit, type TrickCard } from "../types";

/**
 * Exact double-dummy solver: with every hand known, the number of tricks
 * North-South take from here on with best play by all four players.
 *
 * Alpha-beta search over cards held as one 13-bit mask per seat and suit
 * (bit r-2 for rank r). Touching cards in one hand are searched once, and
 * positions at the start of a trick are cached with their bounds in a typed-array
 * hash table. Each card at the root is valued by zero-window searches. A node
 * budget and a deadline keep the browser responsive: past either the solver
 * gives up and returns null so the caller can fall back to its rules.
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

/** A card by suit and rank; in the table, by suit and place from the top instead. */
interface BestMove {
  suit: number;
  rank: number;
}

const SUIT_INDEX: Record<Suit, number> = { C: 0, D: 1, H: 2, S: 3 };

/**
 * Bounds on North-South's tricks for positions at the start of a trick, with the
 * leader's best card found, in an open-addressed hash table of typed arrays. One
 * table serves every solve: starting a new one bumps a generation number instead
 * of clearing or allocating, and the table doubles when it fills.
 */
class PositionTable {
  private bits = 0;
  private mask = 0;
  private keys = new Int32Array(0);
  private stamp = new Int32Array(0);
  readonly lo: Int8Array = new Int8Array(0);
  readonly hi: Int8Array = new Int8Array(0);
  readonly moveSuit: Int8Array = new Int8Array(0);
  readonly moveRank: Int8Array = new Int8Array(0);
  private generation = 1;
  private used = 0;
  /** The solver whose positions the table holds; another solver's trumps may differ. */
  owner: object | null = null;

  constructor() {
    this.allocate(16);
  }

  private allocate(bits: number): void {
    const size = 1 << bits;
    this.bits = bits;
    this.mask = size - 1;
    this.keys = new Int32Array(size * 5);
    this.stamp = new Int32Array(size);
    (this as { lo: Int8Array }).lo = new Int8Array(size);
    (this as { hi: Int8Array }).hi = new Int8Array(size);
    (this as { moveSuit: Int8Array }).moveSuit = new Int8Array(size);
    (this as { moveRank: Int8Array }).moveRank = new Int8Array(size);
    this.used = 0;
  }

  clear(owner: object): void {
    this.owner = owner;
    this.used = 0;
    this.generation += 1;
    if (this.generation > 0x7ffffff0) {
      this.stamp.fill(0);
      this.generation = 1;
    }
  }

  private slot(c0: number, c1: number, c2: number, c3: number, turn: number): number {
    let h = Math.imul(c0, 0x9e3779b1);
    h = Math.imul(h ^ c1, 0x85ebca77);
    h = Math.imul(h ^ c2, 0xc2b2ae3d);
    h = Math.imul(h ^ c3, 0x27d4eb2f) ^ turn;
    let at = (h ^ (h >>> this.bits)) & this.mask;
    for (;;) {
      if (this.stamp[at] !== this.generation) return at;
      const k = at * 5;
      const keys = this.keys;
      if (keys[k] === c0 && keys[k + 1] === c1 && keys[k + 2] === c2 && keys[k + 3] === c3 && keys[k + 4] === turn) return at;
      at = (at + 1) & this.mask;
    }
  }

  /** The entry for a position, or -1 if there is none. */
  find(c0: number, c1: number, c2: number, c3: number, turn: number): number {
    const at = this.slot(c0, c1, c2, c3, turn);
    return this.stamp[at] === this.generation ? at : -1;
  }

  /** Tighten a position's bounds, and remember the leader's best card if one is given. */
  put(c0: number, c1: number, c2: number, c3: number, turn: number, lo: number, hi: number, suit: number, rank: number): void {
    if (this.used * 2 > this.mask) this.grow();
    const at = this.slot(c0, c1, c2, c3, turn);
    if (this.stamp[at] !== this.generation) {
      this.stamp[at] = this.generation;
      const k = at * 5;
      this.keys[k] = c0;
      this.keys[k + 1] = c1;
      this.keys[k + 2] = c2;
      this.keys[k + 3] = c3;
      this.keys[k + 4] = turn;
      this.lo[at] = 0;
      this.hi[at] = 13;
      this.moveSuit[at] = -1;
      this.used += 1;
    }
    if (lo > this.lo[at]!) this.lo[at] = lo;
    if (hi < this.hi[at]!) this.hi[at] = hi;
    if (suit >= 0) {
      this.moveSuit[at] = suit;
      this.moveRank[at] = rank;
    }
  }

  private grow(): void {
    const { keys, stamp, lo, hi, moveSuit, moveRank, generation } = this;
    const size = stamp.length;
    this.allocate(this.bits + 1);
    for (let i = 0; i < size; i++) {
      if (stamp[i] !== generation) continue;
      const k = i * 5;
      const at = this.slot(keys[k]!, keys[k + 1]!, keys[k + 2]!, keys[k + 3]!, keys[k + 4]!);
      this.stamp[at] = generation;
      this.keys.set(keys.subarray(k, k + 5), at * 5);
      this.lo[at] = lo[i]!;
      this.hi[at] = hi[i]!;
      this.moveSuit[at] = moveSuit[i]!;
      this.moveRank[at] = moveRank[i]!;
      this.used += 1;
    }
  }
}

const TABLE = new PositionTable();

export class Solver {
  private readonly hands = new Int32Array(16);
  private readonly trickSeat = [0, 0, 0, 0];
  private readonly trickSuit = [0, 0, 0, 0];
  private readonly trickRank = [0, 0, 0, 0];
  private trickLen = 0;
  private turn = 0;
  private readonly trump: number;
  /** Suit codes of the position being looked up, set by positionKey. */
  private readonly code = [0, 0, 0, 0];
  /** Move buffers, thirteen slots for each card played below the root. */
  private readonly moveSuit = new Int8Array(53 * 13);
  private readonly moveRank = new Int8Array(53 * 13);
  private readonly moveScore = new Int16Array(53 * 13);
  private ply = 0;
  /** Cards still held, across all four hands. */
  private cardsLeft = 0;
  private nodes = 0;
  private budget = 0;
  private deadline = Infinity;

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
    for (let i = 0; i < 16; i++) this.cardsLeft += popcount(this.hands[i]!);
  }

  /** Nodes searched so far, across every call on this solver. */
  get searched(): number {
    return this.nodes;
  }

  /**
   * North-South tricks from here, or null if the node budget runs out or the clock
   * passes the deadline (a performance.now() time).
   */
  solve(maxNodes = 2_000_000, deadline = Infinity): number | null {
    this.budget = this.nodes + maxNodes;
    this.deadline = deadline;
    if (TABLE.owner !== this) TABLE.clear(this);
    try {
      return this.search(-1, 14);
    } catch (error) {
      if (error instanceof OutOfBudget) return null;
      throw error;
    }
  }

  /**
   * North-South tricks from here after each legal card the player to move could
   * play, keyed by "S14" style card keys. Null if the budget or the deadline runs out.
   */
  solveEach(maxNodes = 2_000_000, deadline = Infinity): Map<string, number> | null {
    this.budget = this.nodes + maxNodes;
    this.deadline = deadline;
    if (TABLE.owner !== this) TABLE.clear(this);
    const seat = this.turn;
    const out = new Map<string, number>();
    try {
      let guess = -1;
      for (const group of this.moveGroups(seat)) {
        const value = guess < 0 ? this.tryMove(seat, group.suit, group.rank, -1, 14) : this.zeroWindow(seat, group.suit, group.rank, guess);
        guess = value;
        for (const rank of group.members) out.set(`${SUITS[group.suit]}${rank}`, value);
      }
    } catch (error) {
      if (error instanceof OutOfBudget) return null;
      throw error;
    }
    return out;
  }

  /**
   * The exact value of one card by a series of zero-width searches (MTD(f)),
   * starting from a guess such as the value of the card tried before it. Each
   * asks only "at least this many?", which cuts far more of the tree than a full
   * window, and the table keeps the bounds learned between them.
   */
  private zeroWindow(seat: number, suit: number, rank: number, guess: number): number {
    let lower = 0;
    let upper = 13;
    let value = guess;
    while (lower < upper) {
      const beta = value === lower ? value + 1 : value;
      value = this.tryMove(seat, suit, rank, beta - 1, beta);
      if (value < beta) upper = value;
      else lower = value;
    }
    return lower;
  }

  private search(alpha: number, beta: number): number {
    if (++this.nodes > this.budget) throw new OutOfBudget();
    if ((this.nodes & 1023) === 0 && performance.now() > this.deadline) throw new OutOfBudget();
    if (this.trickLen === 0) return this.searchTrickStart(alpha, beta);
    return this.searchMoves(alpha, beta, null);
  }

  /**
   * A new trick: look the position up by relative ranks, score a last trick
   * directly, and use the leader's cashable winners as a bound before searching.
   */
  private searchTrickStart(alpha: number, beta: number): number {
    const left = this.cardsLeft >> 2;
    if (left === 0) return 0;
    if (left === 1) return this.lastTrick();

    this.positionKey();
    const [c0, c1, c2, c3] = this.code as [number, number, number, number];
    const turn = this.turn;
    const at = TABLE.find(c0, c1, c2, c3, turn);
    let lo = at >= 0 ? TABLE.lo[at]! : 0;
    let hi = at >= 0 ? Math.min(TABLE.hi[at]!, left) : left;
    if (lo === hi || lo >= beta) return lo;
    if (hi <= alpha) return hi;

    const leader = this.turn;
    const sure = this.quickTricks(leader, left);
    if ((leader & 1) === 0) {
      if (sure > lo) lo = sure;
    } else if (left - sure < hi) hi = left - sure;
    if (lo >= beta || hi <= alpha) {
      TABLE.put(c0, c1, c2, c3, turn, lo, hi, -1, 0);
      return lo >= beta ? lo : hi;
    }

    const startAlpha = alpha;
    const startBeta = beta;
    if (lo > alpha) alpha = lo;
    if (hi < beta) beta = hi;
    const hint = at >= 0 && TABLE.moveSuit[at]! >= 0 ? { suit: TABLE.moveSuit[at]!, rank: TABLE.moveRank[at]! } : null;
    const found = { move: null as BestMove | null };
    const best = this.searchMoves(alpha, beta, hint === null ? null : this.fromRelative(hint), found);
    const move = found.move ? this.toRelative(found.move) : null;
    const suit = move ? move.suit : -1;
    const rank = move ? move.rank : 0;
    // Fail-soft: a result outside the window the caller asked for is only a bound.
    if (best <= startAlpha) TABLE.put(c0, c1, c2, c3, turn, lo, best, suit, rank);
    else if (best >= startBeta) TABLE.put(c0, c1, c2, c3, turn, best, hi, suit, rank);
    else TABLE.put(c0, c1, c2, c3, turn, best, best, suit, rank);
    return best;
  }

  private searchMoves(alpha: number, beta: number, first: BestMove | null, found?: { move: BestMove | null }): number {
    const seat = this.turn;
    const maximizing = (seat & 1) === 0;
    let best = maximizing ? -1 : 99;
    const base = this.ply * 13;
    const count = this.generate(seat, base);
    if (first) {
      for (let i = base; i < base + count; i++) {
        if (this.moveSuit[i] === first.suit && this.sameGroup(seat, first.suit, this.moveRank[i]!, first.rank)) {
          this.swapMoves(base, i);
          break;
        }
      }
    }
    for (let i = base; i < base + count; i++) {
      const suit = this.moveSuit[i]!;
      const rank = this.moveRank[i]!;
      const value = this.tryMove(seat, suit, rank, alpha, beta);
      if (maximizing ? value > best : value < best) {
        best = value;
        if (found) found.move = { suit, rank };
      }
      if (maximizing) {
        if (best > alpha) alpha = best;
      } else if (best < beta) beta = best;
      if (alpha >= beta) break;
    }
    return best;
  }

  private swapMoves(i: number, j: number): void {
    if (i === j) return;
    const suit = this.moveSuit[i]!;
    const rank = this.moveRank[i]!;
    const score = this.moveScore[i]!;
    this.moveSuit[i] = this.moveSuit[j]!;
    this.moveRank[i] = this.moveRank[j]!;
    this.moveScore[i] = this.moveScore[j]!;
    this.moveSuit[j] = suit;
    this.moveRank[j] = rank;
    this.moveScore[j] = score;
  }

  /** True when two cards of one suit in this hand touch, counting cards still out. */
  private sameGroup(seat: number, suit: number, a: number, b: number): boolean {
    if (a === b) return true;
    const mask = this.hands[seat * 4 + suit]!;
    if (!(mask & (1 << (b - 2)))) return false;
    let live = 0;
    for (let s = 0; s < 4; s++) live |= this.hands[s * 4 + suit]!;
    const low = Math.min(a, b) - 2;
    const high = Math.max(a, b) - 2;
    const between = ((1 << high) - 1) & ~((1 << (low + 1)) - 1);
    return (live & between & ~mask) === 0;
  }

  /** The last trick: every hand has one card, so just play it out. */
  private lastTrick(): number {
    const leader = this.turn;
    let bestSeat = leader;
    let bestPower = -1;
    let led = -1;
    for (let k = 0; k < 4; k++) {
      const seat = (leader + k) & 3;
      let suit = 0;
      while (this.hands[seat * 4 + suit] === 0) suit++;
      const rank = 31 - Math.clz32(this.hands[seat * 4 + suit]!);
      if (k === 0) led = suit;
      const power = suit === this.trump ? 100 + rank : suit === led ? rank : -1;
      if (power > bestPower) {
        bestPower = power;
        bestSeat = seat;
      }
    }
    return (bestSeat & 1) === 0 ? 1 : 0;
  }

  /**
   * Tricks the leader can take by cashing top cards, keeping the lead each time.
   * Outside trumps a top card counts only while both opponents who still hold trumps
   * must follow, so it cannot be ruffed.
   */
  private quickTricks(leader: number, left: number): number {
    let total = 0;
    for (let suit = 0; suit < 4; suit++) {
      const mine = this.hands[leader * 4 + suit]!;
      if (mine === 0) continue;
      const live = this.hands[suit]! | this.hands[4 + suit]! | this.hands[8 + suit]! | this.hands[12 + suit]!;
      let tops = 0;
      for (let bit = 12; bit >= 0; bit--) {
        if (!(live & (1 << bit))) continue;
        if (!(mine & (1 << bit))) break;
        tops++;
      }
      if (tops > 0 && this.trump >= 0 && suit !== this.trump) {
        for (const opponent of [(leader + 1) & 3, (leader + 3) & 3]) {
          if (this.hands[opponent * 4 + this.trump] !== 0) tops = Math.min(tops, popcount(this.hands[opponent * 4 + suit]!));
        }
      }
      total += tops;
    }
    return Math.min(total, left);
  }

  /**
   * The position at the start of a trick, by who holds each remaining card in
   * order of rank. Positions that differ only in which small cards are gone
   * play the same and share one entry.
   */
  private positionKey(): void {
    for (let suit = 0; suit < 4; suit++) {
      const m0 = this.hands[suit]!;
      const m1 = this.hands[4 + suit]!;
      const m2 = this.hands[8 + suit]!;
      let live = m0 | m1 | m2 | this.hands[12 + suit]!;
      let code = 1;
      while (live) {
        const b = 1 << (31 - Math.clz32(live));
        live ^= b;
        code = code * 4 + (m0 & b ? 0 : m1 & b ? 1 : m2 & b ? 2 : 3);
      }
      this.code[suit] = code;
    }
  }

  /** A card as its suit and place from the top among the cards still out. */
  private toRelative(move: BestMove): BestMove {
    let live = 0;
    for (let s = 0; s < 4; s++) live |= this.hands[s * 4 + move.suit]!;
    return { suit: move.suit, rank: popcount(live & ~((1 << (move.rank - 1)) - 1)) };
  }

  private fromRelative(move: BestMove): BestMove | null {
    let live = 0;
    for (let s = 0; s < 4; s++) live |= this.hands[s * 4 + move.suit]!;
    let place = 0;
    for (let bit = 12; bit >= 0; bit--) {
      if (!(live & (1 << bit))) continue;
      if (place === move.rank) return { suit: move.suit, rank: bit + 2 };
      place++;
    }
    return null;
  }

  /** Play a card, search the rest, and take the card back. */
  private tryMove(seat: number, suit: number, rank: number, alpha: number, beta: number): number {
    const bit = 1 << (rank - 2);
    this.hands[seat * 4 + suit] &= ~bit;
    this.cardsLeft--;
    const at = this.trickLen;
    this.trickSeat[at] = seat;
    this.trickSuit[at] = suit;
    this.trickRank[at] = rank;
    this.trickLen = at + 1;
    this.ply++;
    let value: number;
    if (this.trickLen === 4) {
      const winner = this.winner();
      const gain = (winner & 1) === 0 ? 1 : 0;
      const seats = this.trickSeat;
      const suits = this.trickSuit;
      const ranks = this.trickRank;
      const s0 = seats[0]!, s1 = seats[1]!, s2 = seats[2]!, s3 = seats[3]!;
      const u0 = suits[0]!, u1 = suits[1]!, u2 = suits[2]!, u3 = suits[3]!;
      const r0 = ranks[0]!, r1 = ranks[1]!, r2 = ranks[2]!, r3 = ranks[3]!;
      this.trickLen = 0;
      this.turn = winner;
      value = gain + this.search(alpha - gain, beta - gain);
      this.trickSeat[0] = s0; this.trickSeat[1] = s1; this.trickSeat[2] = s2; this.trickSeat[3] = s3;
      this.trickSuit[0] = u0; this.trickSuit[1] = u1; this.trickSuit[2] = u2; this.trickSuit[3] = u3;
      this.trickRank[0] = r0; this.trickRank[1] = r1; this.trickRank[2] = r2; this.trickRank[3] = r3;
    } else {
      this.turn = (seat + 1) & 3;
      value = this.search(alpha, beta);
    }
    this.ply--;
    this.trickLen = at;
    this.turn = seat;
    this.hands[seat * 4 + suit] |= bit;
    this.cardsLeft++;
    return value;
  }

  private winner(): number {
    const led = this.trickSuit[0]!;
    let best = 0;
    let bestPower = this.power(led, this.trickRank[0]!, led);
    for (let i = 1; i < this.trickLen; i++) {
      const p = this.power(this.trickSuit[i]!, this.trickRank[i]!, led);
      if (p > bestPower) {
        bestPower = p;
        best = i;
      }
    }
    return this.trickSeat[best]!;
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

  /** How a card ranks in the trick under way: trumps above the suit led, discards nowhere. */
  private power(suit: number, rank: number, led: number): number {
    if (suit === this.trump) return 100 + rank;
    return suit === led ? rank : -1;
  }

  /**
   * Legal moves into the buffers at base, touching cards in one hand as one move,
   * sorted so cut-offs come early: high cards when leading (smarter lead orders
   * searched more nodes on real endgames); when following, the
   * cheapest card that wins, then low cards, and never a ruff of partner's winner.
   * Returns how many there are.
   */
  private generate(seat: number, base: number): number {
    const len = this.trickLen;
    const led = len > 0 ? this.trickSuit[0]! : -1;
    let winPower = -2;
    let partnerWinning = false;
    if (len > 0) {
      let bestIdx = 0;
      winPower = this.power(this.trickSuit[0]!, this.trickRank[0]!, led);
      for (let i = 1; i < len; i++) {
        const p = this.power(this.trickSuit[i]!, this.trickRank[i]!, led);
        if (p > winPower) {
          winPower = p;
          bestIdx = i;
        }
      }
      partnerWinning = (this.trickSeat[bestIdx]! & 1) === (seat & 1);
    }
    const follow = led >= 0 && this.hands[seat * 4 + led] !== 0;
    let count = 0;
    for (let suit = 0; suit < 4; suit++) {
      if (follow && suit !== led) continue;
      const mask = this.hands[seat * 4 + suit]!;
      if (mask === 0) continue;
      let live = this.hands[suit]! | this.hands[4 + suit]! | this.hands[8 + suit]! | this.hands[12 + suit]!;
      for (let i = 0; i < len; i++) if (this.trickSuit[i] === suit) live |= 1 << (this.trickRank[i]! - 2);
      let previous = -1;
      let rest = mask;
      while (rest) {
        const bit = 31 - Math.clz32(rest);
        rest ^= 1 << bit;
        const touching = previous >= 0 && (live & ((1 << previous) - 1) & ~((1 << (bit + 1)) - 1)) === 0;
        const rank = bit + 2;
        let score: number;
        if (len === 0) score = rank;
        else if (partnerWinning) score = (suit === this.trump && led !== this.trump ? 0 : 60) - rank;
        else if (this.power(suit, rank, led) > winPower) score = 100 - rank;
        else score = 40 - rank;
        if (touching) {
          // Same move as the card above: keep the lower card when following, the higher when leading.
          if (len > 0) {
            this.moveRank[base + count - 1] = rank;
            this.moveScore[base + count - 1] = score;
          }
        } else {
          this.moveSuit[base + count] = suit;
          this.moveRank[base + count] = rank;
          this.moveScore[base + count] = score;
          count++;
        }
        previous = bit;
      }
    }
    // Insertion sort, highest score first; stable, so equal scores keep suit order.
    for (let i = base + 1; i < base + count; i++) {
      const suit = this.moveSuit[i]!;
      const rank = this.moveRank[i]!;
      const score = this.moveScore[i]!;
      let j = i - 1;
      while (j >= base && this.moveScore[j]! < score) {
        this.moveSuit[j + 1] = this.moveSuit[j]!;
        this.moveRank[j + 1] = this.moveRank[j]!;
        this.moveScore[j + 1] = this.moveScore[j]!;
        j--;
      }
      this.moveSuit[j + 1] = suit;
      this.moveRank[j + 1] = rank;
      this.moveScore[j + 1] = score;
    }
    return count;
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
