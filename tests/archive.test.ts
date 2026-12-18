import { describe, expect, it } from "vitest";
import { playDeal } from "../src/engine/ai/auto";
import { createDeck, dealHands, shuffle } from "../src/engine/cards";
import { declarerTrickCount } from "../src/engine/play";
import { scoreDeal } from "../src/engine/scoring";
import { SEATS, type Seat } from "../src/engine/types";
import {
  addToArchive,
  ARCHIVE_KEY,
  ARCHIVE_LIMIT,
  buildRecord,
  canPlayFrom,
  clearArchive,
  loadArchive,
  parseRecord,
  positionAt,
  recordJson,
  removeFromArchive,
  stepCount,
  type DealRecord,
} from "../src/ui/archive";

function memoryStore() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
    data,
  };
}

const VUL = { NS: true, EW: false };

function robotDeal(seed: number, dealer: Seat = SEATS[seed % 4]!) {
  const hands = dealHands(shuffle(createDeck(), seed), dealer);
  return playDeal(hands, dealer, VUL);
}

function recordOf(seed: number, dealNumber = 1): DealRecord {
  const deal = robotDeal(seed);
  return buildRecord({
    seed,
    dealNumber,
    hands: deal.hands,
    auction: deal.auction,
    play: deal.play,
    vulnerable: VUL,
    partscore: { NS: 0, EW: 40 },
    result: deal.score.resultText,
    before: { NS: 100, EW: 50 },
    after: { NS: 100 + deal.score.above.NS + deal.score.below.NS, EW: 50 + deal.score.above.EW + deal.score.below.EW },
    savedAt: new Date(Date.UTC(2026, 11, 18, 10, 0, dealNumber)),
  });
}

describe("deal records", () => {
  it("replays seeded deals exactly after a JSON round trip", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const deal = robotDeal(seed * 7919);
      const record = recordOf(seed * 7919);
      const loaded = parseRecord(JSON.parse(recordJson(record)));
      expect(loaded).toEqual(record);
      const end = positionAt(loaded!, stepCount(loaded!));
      expect(end.auction).toEqual(deal.auction);
      expect(end.hands).toEqual(deal.hands);
      if (!deal.play) {
        expect(end.play).toBeNull();
        expect(record.cards).toEqual([]);
        continue;
      }
      expect(end.play!.tricks).toEqual(deal.play.tricks);
      expect(end.play!.finished).toBe(true);
      const again = scoreDeal({
        contract: end.play!.contract,
        tricksWonByDeclarer: declarerTrickCount(end.play!),
        hands: end.hands,
        vulnerable: record.vulnerable,
      });
      expect(again).toEqual(deal.score);
    }
  });

  it("gives a legal position at every step, with the right cards left in each hand", () => {
    const record = recordOf(2026);
    for (let step = 0; step <= stepCount(record); step++) {
      const position = positionAt(record, step);
      expect(position.auction.calls.length).toBe(Math.min(step, record.calls.length));
      const played = Math.max(0, step - record.calls.length);
      if (position.play) {
        const left = SEATS.reduce((sum, seat) => sum + position.play!.hands[seat].length, 0);
        expect(left).toBe(52 - played);
      }
    }
  });

  it("allows play from any call or card before the end, and never changes the record", () => {
    const record = recordOf(4242);
    const frozen = recordJson(record);
    expect(canPlayFrom(record, 0)).toBe(true);
    expect(canPlayFrom(record, stepCount(record))).toBe(false);
    for (let step = 0; step < stepCount(record); step++) {
      const position = positionAt(record, step);
      if (position.auction.finished && !position.play) expect(canPlayFrom(record, step)).toBe(false);
      else expect(canPlayFrom(record, step)).toBe(true);
    }
    expect(recordJson(record)).toBe(frozen);
  });

  it("refuses records it cannot replay", () => {
    const record = recordOf(77);
    expect(parseRecord({ ...record, version: 2 })).toBeNull();
    expect(parseRecord({ ...record, hands: { ...record.hands, N: record.hands.S } })).toBeNull();
    expect(parseRecord({ ...record, calls: record.calls.slice(0, 2) })).toBeNull();
    expect(parseRecord({ ...record, calls: ["9NT", ...record.calls] })).toBeNull();
    if (record.cards.length > 1) {
      const swapped = [record.cards[1]!, record.cards[0]!, ...record.cards.slice(2)];
      expect(parseRecord({ ...record, cards: swapped })).toBeNull();
    }
    expect(parseRecord("not a deal")).toBeNull();
  });
});

describe("deal archive", () => {
  it("keeps the newest twenty, newest first", () => {
    const store = memoryStore();
    const records = Array.from({ length: 25 }, (_, i) => recordOf(1000 + i, i + 1));
    for (const record of records) addToArchive(record, store);
    const kept = loadArchive(store);
    expect(kept).toHaveLength(ARCHIVE_LIMIT);
    expect(kept[0]!.id).toBe(records[24]!.id);
    expect(kept[ARCHIVE_LIMIT - 1]!.id).toBe(records[5]!.id);
  });

  it("deletes one record or all of them", () => {
    const store = memoryStore();
    const a = recordOf(1, 1);
    const b = recordOf(2, 2);
    addToArchive(a, store);
    addToArchive(b, store);
    expect(removeFromArchive(a.id, store).map((r) => r.id)).toEqual([b.id]);
    expect(clearArchive(store)).toEqual([]);
    expect(loadArchive(store)).toEqual([]);
    expect(store.data.has(ARCHIVE_KEY)).toBe(false);
  });

  it("skips records from another version or damaged data without losing the rest", () => {
    const store = memoryStore();
    const good = recordOf(5);
    store.setItem(ARCHIVE_KEY, JSON.stringify([{ ...good, version: 9 }, { nonsense: true }, good]));
    expect(loadArchive(store)).toEqual([good]);
    store.setItem(ARCHIVE_KEY, "{broken");
    expect(loadArchive(store)).toEqual([]);
  });

  it("keeps each record small enough for the browser's storage", () => {
    const size = JSON.stringify(recordOf(31337)).length;
    expect(size).toBeLessThan(2500);
  });
});
