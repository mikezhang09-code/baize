import { describe, expect, it } from "vitest";
import {
  cardKey,
  createDeck,
  dealHands,
  parseCard,
  sameCard,
  shuffle,
  sortHand,
} from "../src/engine/cards";
import { SEATS } from "../src/engine/types";

describe("deck and deal", () => {
  it("builds 52 unique cards", () => {
    const deck = createDeck();
    expect(deck).toHaveLength(52);
    expect(new Set(deck.map(cardKey)).size).toBe(52);
  });

  it("shuffles deterministically and deals 13 cards to each seat", () => {
    const a = shuffle(createDeck(), 42);
    const b = shuffle(createDeck(), 42);
    expect(a).toEqual(b);
    expect(shuffle(createDeck(), 7)).not.toEqual(a);

    const hands = dealHands(a, "N");
    const seen = new Set<string>();
    for (const seat of SEATS) {
      expect(hands[seat]).toHaveLength(13);
      for (const card of hands[seat]) seen.add(cardKey(card));
    }
    expect(seen.size).toBe(52);
    // First card is dealt to the dealer's left (East when North deals), before sorting.
    expect(hands.E.some((card) => sameCard(card, a[0]!))).toBe(true);
    expect(hands.S.some((card) => sameCard(card, a[1]!))).toBe(true);
    expect(hands.W.some((card) => sameCard(card, a[2]!))).toBe(true);
    expect(hands.N.some((card) => sameCard(card, a[3]!))).toBe(true);
  });

  it("sorts a hand spades-high, ace-high", () => {
    const sorted = sortHand([parseCard("2C"), parseCard("AS"), parseCard("KH"), parseCard("3S")]);
    expect(sorted.map(cardKey)).toEqual(["S14", "S3", "H13", "C2"]);
  });
});
