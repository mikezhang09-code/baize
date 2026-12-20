import { applyCall, contractOf, createAuction } from "../engine/auction";
import { formatRank, parseCard } from "../engine/cards";
import { applyPlay, startPlay } from "../engine/play";
import type { WhyLog } from "../engine/ai/why";
import { parseWhyLog } from "./why";
import { SEATS, STRAINS, type AuctionState, type Call, type Card, type PlayState, type Seat, type Side, type Strain } from "../engine/types";

/**
 * Finished deals kept in the browser so they can be replayed, downloaded as JSON
 * and played again from any call or card. A record holds the actual calls and
 * cards, so a replay never asks the robots again and cannot drift.
 */

export const ARCHIVE_KEY = "baize-archive";
export const ARCHIVE_LIMIT = 20;
export const RECORD_VERSION = 1;

export interface DealRecord {
  version: 1;
  /** Unique within the archive. */
  id: string;
  /** ISO time the deal finished. */
  savedAt: string;
  seed: number;
  /** Deal number within its rubber, from 1. */
  dealNumber: number;
  dealer: Seat;
  vulnerable: Record<Side, boolean>;
  /** Partscores below the line when the deal started, which decide whether a contract makes game. */
  partscore: Record<Side, number>;
  /** Each seat's thirteen cards as codes such as "AS 10H 2C". */
  hands: Record<Seat, string>;
  /** Every call in order: "P", "X", "XX" or a bid such as "1C", "3NT". */
  calls: string[];
  /** Every card in the order it was played. */
  cards: string[];
  /** The scorer's one-line result, such as "4♠ by S made with 1 overtrick". */
  result: string;
  /** Points this deal added for each side. */
  delta: Record<Side, number>;
  /** Rubber totals before and after the deal. */
  before: Record<Side, number>;
  after: Record<Side, number>;
  /** Why the robots made each call and card, when the deal kept it. Older records have none. */
  whys?: WhyLog;
  /** Set for a deal played at an online table: which rubber at that table. Such a record has no seed. */
  rubber?: number;
}

export interface RecordInput {
  seed: number;
  dealNumber: number;
  hands: Record<Seat, Card[]>;
  auction: AuctionState;
  play: PlayState | null;
  vulnerable: Record<Side, boolean>;
  partscore: Record<Side, number>;
  result: string;
  before: Record<Side, number>;
  after: Record<Side, number>;
  savedAt?: Date;
  whys?: WhyLog | null;
}

export function cardCode(card: Card): string {
  return `${formatRank(card.rank)}${card.suit}`;
}

export function callCode(call: Call): string {
  if (call.type === "pass") return "P";
  if (call.type === "double") return "X";
  if (call.type === "redouble") return "XX";
  return `${call.level}${call.strain}`;
}

export function parseCall(code: string): Call {
  if (code === "P") return { type: "pass" };
  if (code === "X") return { type: "double" };
  if (code === "XX") return { type: "redouble" };
  const level = Number(code.slice(0, 1));
  const strain = code.slice(1);
  if (!Number.isInteger(level) || level < 1 || level > 7 || !(STRAINS as readonly string[]).includes(strain)) {
    throw new Error(`bad call: ${code}`);
  }
  return { type: "bid", level, strain: strain as Strain };
}

function handText(cards: Card[]): string {
  return cards.map(cardCode).join(" ");
}

function parseHand(text: string): Card[] {
  return text.trim().split(/\s+/).filter(Boolean).map(parseCard);
}

export function buildRecord(input: RecordInput): DealRecord {
  const savedAt = (input.savedAt ?? new Date()).toISOString();
  const cards: string[] = [];
  if (input.play) {
    for (const trick of input.play.tricks) for (const played of trick.cards) cards.push(cardCode(played.card));
    for (const played of input.play.currentTrick) cards.push(cardCode(played.card));
  }
  return {
    version: 1,
    id: `${input.seed}-${input.dealNumber}-${savedAt}`,
    savedAt,
    seed: input.seed,
    dealNumber: input.dealNumber,
    dealer: input.auction.dealer,
    vulnerable: { ...input.vulnerable },
    partscore: { ...input.partscore },
    hands: { N: handText(input.hands.N), E: handText(input.hands.E), S: handText(input.hands.S), W: handText(input.hands.W) },
    calls: input.auction.calls.map((entry) => callCode(entry.call)),
    cards,
    result: input.result,
    delta: { NS: input.after.NS - input.before.NS, EW: input.after.EW - input.before.EW },
    before: { ...input.before },
    after: { ...input.after },
    ...(input.whys ? { whys: { calls: [...input.whys.calls], cards: [...input.whys.cards] } } : {}),
  };
}

export function recordHands(record: DealRecord): Record<Seat, Card[]> {
  return { N: parseHand(record.hands.N), E: parseHand(record.hands.E), S: parseHand(record.hands.S), W: parseHand(record.hands.W) };
}

/** Steps in a record: one per call, then one per card. */
export function stepCount(record: DealRecord): number {
  return record.calls.length + record.cards.length;
}

export interface Position {
  hands: Record<Seat, Card[]>;
  auction: AuctionState;
  /** Null until the auction has ended in a contract. */
  play: PlayState | null;
}

/**
 * The table after the first `step` calls and cards of a record, rebuilt through the
 * rules engine. Throws if the record breaks a rule, so a damaged record is caught.
 */
export function positionAt(record: DealRecord, step: number): Position {
  const hands = recordHands(record);
  let auction = createAuction(record.dealer);
  const callSteps = Math.min(step, record.calls.length);
  for (let i = 0; i < callSteps; i++) auction = applyCall(auction, parseCall(record.calls[i]!));
  let play: PlayState | null = null;
  if (auction.finished) {
    const contract = contractOf(auction);
    if (contract) {
      play = startPlay(contract, hands);
      const cardSteps = Math.max(0, Math.min(step - record.calls.length, record.cards.length));
      for (let i = 0; i < cardSteps; i++) {
        const card = parseCard(record.cards[i]!);
        if (!play.hands[play.turn].some((held) => held.suit === card.suit && held.rank === card.rank)) {
          throw new Error(`card ${record.cards[i]} is not in ${play.turn}'s hand`);
        }
        play = applyPlay(play, card);
      }
    }
  }
  return { hands, auction, play };
}

/** Whether play can restart at this step: not once the deal is over or passed out. */
export function canPlayFrom(record: DealRecord, step: number): boolean {
  if (step < 0 || step >= stepCount(record)) return false;
  const position = positionAt(record, step);
  if (!position.auction.finished) return true;
  return position.play !== null && !position.play.finished;
}

function isSidePair(value: unknown): value is Record<Side, number> {
  const pair = value as Record<string, unknown> | null;
  return !!pair && Number.isFinite(pair.NS) && Number.isFinite(pair.EW);
}

/** A checked record, or null when the data is not a record this version can replay. */
export function parseRecord(value: unknown): DealRecord | null {
  const r = value as Partial<DealRecord> | null;
  if (!r || typeof r !== "object" || r.version !== RECORD_VERSION) return null;
  if (typeof r.id !== "string" || typeof r.savedAt !== "string" || typeof r.result !== "string") return null;
  if (!Number.isFinite(r.seed) || !Number.isInteger(r.dealNumber)) return null;
  if (!SEATS.includes(r.dealer as Seat)) return null;
  const vul = r.vulnerable as Record<string, unknown> | undefined;
  if (!vul || typeof vul.NS !== "boolean" || typeof vul.EW !== "boolean") return null;
  if (!isSidePair(r.partscore) || !isSidePair(r.delta) || !isSidePair(r.before) || !isSidePair(r.after)) return null;
  const hands = r.hands as Record<string, unknown> | undefined;
  if (!hands || !SEATS.every((seat) => typeof hands[seat] === "string")) return null;
  if (!Array.isArray(r.calls) || !r.calls.every((c) => typeof c === "string")) return null;
  if (!Array.isArray(r.cards) || !r.cards.every((c) => typeof c === "string")) return null;
  const record = r as DealRecord;
  if ("rubber" in record && !(Number.isInteger(record.rubber) && record.rubber! >= 1)) delete record.rubber;
  // The reasons are a nicety: a record whose reasons cannot be read is kept without them.
  if ("whys" in record) {
    const whys = parseWhyLog(record.whys);
    if (whys) record.whys = whys;
    else delete record.whys;
  }
  try {
    const dealt = recordHands(record);
    const seen = new Set<string>();
    for (const seat of SEATS) {
      if (dealt[seat].length !== 13) return null;
      for (const card of dealt[seat]) seen.add(cardCode(card));
    }
    if (seen.size !== 52) return null;
    const end = positionAt(record, stepCount(record));
    if (!end.auction.finished) return null;
  } catch {
    return null;
  }
  return record;
}

export function recordJson(record: DealRecord): string {
  return `${JSON.stringify(record, null, 2)}\n`;
}

export function recordFileName(record: DealRecord): string {
  return `baize-deal-${record.seed}-${record.dealNumber}.json`;
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function defaultStore(): Store | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** The archive, newest first. Records this version cannot read are skipped. */
export function loadArchive(store: Store | null = defaultStore()): DealRecord[] {
  if (!store) return [];
  let raw: string | null;
  try {
    raw = store.getItem(ARCHIVE_KEY);
  } catch {
    return [];
  }
  if (!raw) return [];
  try {
    const data = JSON.parse(raw) as unknown;
    if (!Array.isArray(data)) return [];
    return data.map(parseRecord).filter((record): record is DealRecord => record !== null).slice(0, ARCHIVE_LIMIT);
  } catch {
    return [];
  }
}

function write(records: DealRecord[], store: Store | null): void {
  if (!store) return;
  try {
    if (records.length === 0) store.removeItem(ARCHIVE_KEY);
    else store.setItem(ARCHIVE_KEY, JSON.stringify(records));
  } catch {
    /* storage full or blocked: the game goes on without the archive */
  }
}

/** Put a record first, keep the newest twenty, and return the new list. */
export function addToArchive(record: DealRecord, store: Store | null = defaultStore()): DealRecord[] {
  const records = [record, ...loadArchive(store).filter((other) => other.id !== record.id)].slice(0, ARCHIVE_LIMIT);
  write(records, store);
  return records;
}

export function removeFromArchive(id: string, store: Store | null = defaultStore()): DealRecord[] {
  const records = loadArchive(store).filter((record) => record.id !== id);
  write(records, store);
  return records;
}

export function clearArchive(store: Store | null = defaultStore()): DealRecord[] {
  write([], store);
  return [];
}
