import {
  SEATS,
  SUITS,
  type Card,
  type Rank,
  type Seat,
  type Side,
  type Strain,
  type Suit,
} from "./types";

export const RANK_LABEL: Record<number, string> = {
  14: "A",
  13: "K",
  12: "Q",
  11: "J",
  10: "10",
  9: "9",
  8: "8",
  7: "7",
  6: "6",
  5: "5",
  4: "4",
  3: "3",
  2: "2",
};

export const SUIT_GLYPH: Record<Suit, string> = {
  C: "♣",
  D: "♦",
  H: "♥",
  S: "♠",
};

export const STRAIN_GLYPH: Record<Strain, string> = {
  C: "♣",
  D: "♦",
  H: "♥",
  S: "♠",
  NT: "NT",
};

/** Higher number outranks in the auction and in hand display (spades leftmost). */
export const SUIT_RANK: Record<Suit, number> = { C: 0, D: 1, H: 2, S: 3 };

export function seatIndex(seat: Seat): number {
  return SEATS.indexOf(seat);
}

export function leftOf(seat: Seat): Seat {
  return SEATS[(seatIndex(seat) + 1) % 4];
}

export function partnerOf(seat: Seat): Seat {
  return SEATS[(seatIndex(seat) + 2) % 4];
}

export function sideOf(seat: Seat): Side {
  return seat === "N" || seat === "S" ? "NS" : "EW";
}

export function otherSide(side: Side): Side {
  return side === "NS" ? "EW" : "NS";
}

export function cardKey(card: Card): string {
  return `${card.suit}${card.rank}`;
}

export function sameCard(a: Card, b: Card): boolean {
  return a.suit === b.suit && a.rank === b.rank;
}

export function isRed(suit: Suit): boolean {
  return suit === "H" || suit === "D";
}

export function createDeck(): Card[] {
  const deck: Card[] = [];
  for (const suit of SUITS) {
    for (let rank = 2; rank <= 14; rank++) deck.push({ suit, rank });
  }
  return deck;
}

/** mulberry32. Same seed always yields the same shuffle. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle(deck: Card[], seed: number): Card[] {
  const next = mulberry32(seed);
  const cards = deck.map((card) => ({ ...card }));
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    const tmp = cards[i]!;
    cards[i] = cards[j]!;
    cards[j] = tmp;
  }
  return cards;
}

export function sortHand(hand: Card[]): Card[] {
  return [...hand].sort((a, b) => {
    if (a.suit !== b.suit) return SUIT_RANK[b.suit] - SUIT_RANK[a.suit];
    return b.rank - a.rank;
  });
}

/**
 * Deal clockwise one card at a time, beginning with the seat on the dealer's left.
 * Hands are returned sorted for display, not in deal order.
 */
export function dealHands(deck: Card[], dealer: Seat): Record<Seat, Card[]> {
  if (deck.length !== 52) throw new Error(`expected 52 cards, got ${deck.length}`);
  const hands: Record<Seat, Card[]> = { N: [], E: [], S: [], W: [] };
  let seat = leftOf(dealer);
  for (const card of deck) {
    hands[seat].push(card);
    seat = leftOf(seat);
  }
  for (const s of SEATS) hands[s] = sortHand(hands[s]);
  return hands;
}

export function copyHands(hands: Record<Seat, Card[]>): Record<Seat, Card[]> {
  return {
    N: sortHand(hands.N),
    E: sortHand(hands.E),
    S: sortHand(hands.S),
    W: sortHand(hands.W),
  };
}

const RANK_CHAR: Record<string, Rank> = {
  A: 14,
  K: 13,
  Q: 12,
  J: 11,
  T: 10,
  "10": 10,
  "9": 9,
  "8": 8,
  "7": 7,
  "6": 6,
  "5": 5,
  "4": 4,
  "3": 3,
  "2": 2,
};

/** "AS", "TH", "10D", "9C". */
export function parseCard(code: string): Card {
  const trimmed = code.trim().toUpperCase();
  const suitCh = trimmed.slice(-1);
  const rankCh = trimmed.slice(0, -1);
  const suit = suitCh === "C" || suitCh === "D" || suitCh === "H" || suitCh === "S" ? suitCh : null;
  const rank = RANK_CHAR[rankCh];
  if (!suit || rank === undefined) throw new Error(`bad card: ${code}`);
  return { suit, rank };
}

/** Space-separated codes: "AS KH TD 9C". */
export function parseCards(text: string): Card[] {
  return text
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map(parseCard);
}

export function formatRank(rank: Rank): string {
  return RANK_LABEL[rank] ?? String(rank);
}

export function formatCard(card: Card): string {
  return `${formatRank(card.rank)}${SUIT_GLYPH[card.suit]}`;
}

export function handDiagram(hand: Card[]): string[] {
  const sorted = sortHand(hand);
  const lines: string[] = [];
  for (const suit of ["S", "H", "D", "C"] as Suit[]) {
    const ranks = sorted.filter((card) => card.suit === suit).map((card) => formatRank(card.rank));
    lines.push(`${SUIT_GLYPH[suit]} ${ranks.join(" ") || "—"}`);
  }
  return lines;
}
