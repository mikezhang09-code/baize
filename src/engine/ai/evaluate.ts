import { SUITS, type Card, type Rank, type Suit } from "../types";

export interface HandEval {
  hcp: number;
  len: Record<Suit, number>;
  ranks: Record<Suit, Rank[]>;
  pattern: string;
  balanced: boolean;
}

const HCP: Record<number, number> = { 14: 4, 13: 3, 12: 2, 11: 1 };

export function cardHcp(rank: Rank): number {
  return HCP[rank] ?? 0;
}

export function evaluate(hand: Card[]): HandEval {
  const len = { C: 0, D: 0, H: 0, S: 0 } as Record<Suit, number>;
  const ranks = { C: [], D: [], H: [], S: [] } as Record<Suit, Rank[]>;
  let hcp = 0;
  for (const card of hand) {
    len[card.suit] += 1;
    ranks[card.suit].push(card.rank);
    hcp += cardHcp(card.rank);
  }
  for (const suit of SUITS) ranks[suit].sort((a, b) => b - a);
  const pattern = SUITS.map((suit) => len[suit])
    .sort((a, b) => b - a)
    .join("");
  const balanced = pattern === "4333" || pattern === "4432" || pattern === "5332";
  return { hcp, len, ranks, pattern, balanced };
}

export function suitHonors(ev: HandEval, suit: Suit): number {
  return ev.ranks[suit].filter((rank) => rank >= 12).length + (ev.ranks[suit].includes(11) ? 1 : 0);
}

/** High-card points plus shortness, for deciding a raise once a fit is known. */
export function supportPoints(ev: HandEval, trump: Suit): number {
  let extra = 0;
  for (const suit of SUITS) {
    if (suit === trump) continue;
    if (ev.len[suit] === 0) extra += 3;
    else if (ev.len[suit] === 1) extra += 2;
    else if (ev.len[suit] === 2) extra += 1;
  }
  return ev.hcp + extra;
}
