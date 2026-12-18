import { readFileSync } from "node:fs";
import { duplicateScore, imps } from "./match";
import { applyCall, createAuction, bidHistory } from "../src/engine/auction";
import { sideOf } from "../src/engine/cards";
import { leadHint } from "../src/engine/ai/playCard";
import type { AuctionState, Call, Card, Contract, Seat, Side, Strain, Suit } from "../src/engine/types";

/**
 * Reading opening-lead studies written by bench:leads: the defenders' double-dummy
 * tricks after every lead, scored against the rules' own lead on the same deals.
 */

export interface Study {
  board: number;
  vul: Record<Side, boolean>;
  calls: string[];
  dealer: Seat;
  contract: Contract;
  leader: Seat;
  hands: Record<Seat, string>;
  rule: string;
  defenders: Record<string, number>;
}

export interface LeadContext {
  hand: Card[];
  trump: Suit | null;
  contract: Contract;
  auction: AuctionState;
  leader: Seat;
  partnerSuit: Suit | null;
  /** Suits declarer or dummy bid naturally. */
  theirSuits: Suit[];
  /** Suits declarer's side never bid, and not trumps. */
  unbid: Suit[];
}

const SUITS: Suit[] = ["S", "H", "D", "C"];
const parseCard = (key: string): Card => ({ suit: key[0] as Suit, rank: Number(key.slice(1)) });
const parseCall = (text: string): Call =>
  text === "P" ? { type: "pass" } : text === "X" ? { type: "double" } : text === "XX" ? { type: "redouble" } : { type: "bid", level: Number(text[0]), strain: text.slice(1) as Strain };

export function contextOf(study: Study): LeadContext {
  let auction = createAuction(study.dealer);
  for (const text of study.calls) auction = applyCall(auction, parseCall(text));
  const hand = study.hands[study.leader].split(" ").map(parseCard);
  const declarerSide = sideOf(study.contract.declarer);
  const history = bidHistory(auction);
  const theirSuits = [...new Set(history.filter((entry) => sideOf(entry.seat) === declarerSide && entry.strain !== "NT").map((entry) => entry.strain as Suit))];
  const trump = study.contract.strain === "NT" ? null : (study.contract.strain as Suit);
  return {
    hand,
    trump,
    contract: study.contract,
    auction,
    leader: study.leader,
    partnerSuit: leadHint(auction, study.leader),
    theirSuits,
    unbid: SUITS.filter((suit) => suit !== trump && !theirSuits.includes(suit)),
  };
}

export function load(files: string[]): Study[] {
  return files.flatMap((file) =>
    readFileSync(file, "utf8").split("\n").filter((line) => line.startsWith("{")).map((line) => JSON.parse(line) as Study),
  );
}

const key = (card: Card) => `${card.suit}${card.rank}`;

/** IMPs to the defenders from leading this card rather than the rules' card. */
export function impsOver(study: Study, card: Card, against: string = study.rule): number {
  const declarerTricks = (lead: string) => 13 - study.defenders[lead]!;
  const sign = sideOf(study.contract.declarer) === "NS" ? 1 : -1;
  const ours = duplicateScore(study.contract, declarerTricks(key(card)), study.vul) * sign;
  const theirs = duplicateScore(study.contract, declarerTricks(against), study.vul) * sign;
  return -imps(ours - theirs);
}

export function defeated(study: Study, card: Card): boolean {
  return study.defenders[key(card)]! >= 13 - (study.contract.level + 6) + 1;
}

export type LeadRule = (context: LeadContext) => Card;

export function report(studies: Study[], rules: Record<string, LeadRule>): void {
  const contexts = studies.map(contextOf);
  const groups: [string, (s: Study) => boolean][] = [
    ["all", () => true],
    ["notrump", (s) => s.contract.strain === "NT"],
    ["suit", (s) => s.contract.strain !== "NT"],
  ];
  for (const [label, filter] of groups) {
    const chosen = studies.map((study, i) => [study, contexts[i]!] as const).filter(([study]) => filter(study));
    const n = chosen.length;
    const best = chosen.reduce((sum, [study]) => sum + Math.max(...Object.values(study.defenders)), 0) / n;
    const ruleTricks = chosen.reduce((sum, [study]) => sum + study.defenders[study.rule]!, 0) / n;
    const ruleSets = chosen.filter(([study]) => defeated(study, parseCard(study.rule))).length / n;
    console.log(`\n${label}: ${n} deals; defenders' tricks with the best lead ${best.toFixed(3)}, rules' lead ${ruleTricks.toFixed(3)} (sets ${(ruleSets * 100).toFixed(1)}%)`);
    for (const [name, rule] of Object.entries(rules)) {
      let tricks = 0;
      let sets = 0;
      let imp = 0;
      let sq = 0;
      for (const [study, context] of chosen) {
        const card = rule(context);
        tricks += study.defenders[key(card)]!;
        if (defeated(study, card)) sets += 1;
        const x = impsOver(study, card);
        imp += x;
        sq += x * x;
      }
      const mean = imp / n;
      const margin = 1.96 * Math.sqrt(Math.max(0, sq / n - mean * mean) / n);
      console.log(`  ${name.padEnd(28)} tricks ${(tricks / n).toFixed(3)}  sets ${((sets / n) * 100).toFixed(1)}%  IMPs vs rules ${mean >= 0 ? "+" : ""}${mean.toFixed(3)} ±${margin.toFixed(3)}`);
    }
  }
}

/** What kind of opening lead a card is, for comparing kinds across many deals. */
export function leadKind(context: LeadContext, card: Card): string {
  const holding = context.hand.filter((other) => other.suit === card.suit).sort((a, b) => b.rank - a.rank);
  const ranks = holding.map((other) => other.rank);
  const has = (rank: number) => ranks.includes(rank);
  const top = ranks[0]!;
  const where = card.suit === context.trump ? "trump" : card.suit === context.partnerSuit ? "partner's" : context.theirSuits.includes(card.suit) ? "their" : "unbid";
  let shape: string;
  if (holding.length === 1) shape = "singleton";
  else if (card.rank === 14 && has(13)) shape = "A from AK";
  else if (card.rank === 13 && has(14)) shape = "K from AK";
  else if (card.rank === 14) shape = "A without K";
  else if (card.rank === top && card.rank >= 10 && has(card.rank - 1) && (has(card.rank - 2) || card.rank >= 12)) shape = has(card.rank - 2) ? "top of 3 touching" : "top of 2 touching";
  else if (card.rank === top && holding.length === 2) shape = top >= 11 ? "honour doubleton" : "small doubleton";
  else if (has(14) && card.rank !== top) shape = "underlead A";
  else if (top === 13 && card.rank !== top) shape = "low from K";
  else if (top === 12 && card.rank !== top) shape = "low from Q";
  else if (top === 11 && card.rank !== top) shape = "low from J";
  else if (top <= 10) shape = card.rank === top ? "top of small" : "low from small";
  else shape = "other honour";
  return `${where}: ${shape}`;
}

/** Mean defenders' tricks for each kind of lead, against the mean of all thirteen leads on that deal. */
export function kinds(studies: Study[], strain: "NT" | "suit"): void {
  const sums = new Map<string, { n: number; rel: number; imp: number }>();
  for (const study of studies) {
    if ((study.contract.strain === "NT") !== (strain === "NT")) continue;
    const context = contextOf(study);
    const values = Object.values(study.defenders);
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    for (const card of context.hand) {
      const kind = leadKind(context, card);
      const entry = sums.get(kind) ?? { n: 0, rel: 0, imp: 0 };
      entry.n += 1;
      entry.rel += study.defenders[key(card)]! - mean;
      entry.imp += impsOver(study, card);
      sums.set(kind, entry);
    }
  }
  console.log(`\n${strain} contracts: kind of lead, how often available, tricks against the deal's average lead, IMPs against the rules' lead`);
  for (const [kind, entry] of [...sums].sort((a, b) => b[1].rel / b[1].n - a[1].rel / a[1].n)) {
    if (entry.n < 20) continue;
    console.log(`  ${kind.padEnd(34)} ${String(entry.n).padStart(5)}  ${(entry.rel / entry.n >= 0 ? "+" : "") + (entry.rel / entry.n).toFixed(3)}  ${(entry.imp / entry.n >= 0 ? "+" : "") + (entry.imp / entry.n).toFixed(2)}`);
  }
}

