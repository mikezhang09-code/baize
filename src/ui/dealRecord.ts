import { describeCall, formatContract } from "../engine/auction";
import { formatCard, handDiagram, leftOf } from "../engine/cards";
import type { WhyLog } from "../engine/ai/why";
import type { AuctionState, Card, DealScore, PlayState, Seat, Side } from "../engine/types";
import { callWhyText, cardWhyText } from "./why";

const SEAT_NAME: Record<Seat, string> = { N: "North", E: "East", S: "South", W: "West" };
const TABLE_ORDER: Seat[] = ["W", "N", "E", "S"];

export interface DealRecordInput {
  seed: number;
  /** Deal number within the rubber, starting at 1. */
  dealNumber: number;
  hands: Record<Seat, Card[]>;
  auction: AuctionState;
  play: PlayState | null;
  score: DealScore | null;
  vulnerable: Record<Side, boolean> | null;
  /** The robots' reasons, when the deal kept them. */
  whys?: WhyLog | null;
}

/** Who sat at the keyboard for a seat's cards: South always, and North's too when South declares. */
function humanPlays(play: PlayState, seat: Seat): boolean {
  if (play.dummy === "S") return false;
  if (play.contract.declarer === "S") return seat === "S" || seat === play.dummy;
  return seat === "S";
}

function vulText(vul: Record<Side, boolean> | null): string {
  if (!vul) return "unknown";
  if (vul.NS && vul.EW) return "Both";
  if (vul.NS) return "North-South";
  if (vul.EW) return "East-West";
  return "None";
}

function handsBlock(hands: Record<Seat, Card[]>): string {
  const n = handDiagram(hands.N);
  const e = handDiagram(hands.E);
  const s = handDiagram(hands.S);
  const w = handDiagram(hands.W);
  const pad = " ".repeat(20);
  const lines: string[] = [];
  lines.push(`${pad}North`);
  for (const line of n) lines.push(`${pad}${line}`);
  lines.push(`${"West".padEnd(40)}East`);
  for (let i = 0; i < 4; i++) lines.push(`${w[i]!.padEnd(40)}${e[i]}`);
  lines.push(`${pad}South`);
  for (const line of s) lines.push(`${pad}${line}`);
  return ["```", ...lines, "```"].join("\n");
}

function auctionTable(auction: AuctionState, whys: WhyLog | null): string {
  const rows: string[][] = [];
  let row: string[] = [];
  const start = TABLE_ORDER.indexOf(auction.dealer);
  for (let i = 0; i < start; i++) row.push("");
  for (const entry of auction.calls) {
    const human = entry.seat === "S";
    row.push(`${describeCall(entry.call)}${human ? " *" : ""}`);
    if (row.length === 4) {
      rows.push(row);
      row = [];
    }
  }
  if (row.length) {
    while (row.length < 4) row.push("");
    rows.push(row);
  }
  const sequence = auction.calls.map((entry, index) => {
    const why = whys?.calls[index];
    const reason = why ? ` (why: ${callWhyText("en", why)})` : "";
    return `${index + 1}. ${SEAT_NAME[entry.seat]}: ${describeCall(entry.call)}${entry.seat === "S" ? " *" : ""}${reason}`;
  });
  return [
    "| West | North | East | South |",
    "| --- | --- | --- | --- |",
    ...rows.map((cells) => `| ${cells.join(" | ")} |`),
    "",
    "Call by call:",
    "",
    ...sequence,
  ].join("\n");
}

function playTable(play: PlayState): string {
  const declarerSide: Side = play.contract.declarer === "N" || play.contract.declarer === "S" ? "NS" : "EW";
  let declarerTricks = 0;
  let defenderTricks = 0;
  const rows = play.tricks.map((trick, index) => {
    const winnerSide: Side = trick.winner === "N" || trick.winner === "S" ? "NS" : "EW";
    if (winnerSide === declarerSide) declarerTricks += 1;
    else defenderTricks += 1;
    const cells = trick.cards.map(
      (played) => `${played.seat} ${formatCard(played.card)}${humanPlays(play, played.seat) ? " *" : ""}`,
    );
    const leader = trick.cards[0]?.seat;
    return `| ${index + 1} | ${leader ? SEAT_NAME[leader] : ""} | ${cells.join(" | ")} | ${SEAT_NAME[trick.winner]} | ${declarerTricks}–${defenderTricks} |`;
  });
  return [
    "Each row lists the cards in the order they were played. The winner of a trick leads the next one.",
    "",
    "| Trick | Led by | 1st card | 2nd card | 3rd card | 4th card | Won by | Declarer–defence |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
    ...rows,
  ].join("\n");
}

function cardReasons(play: PlayState, whys: WhyLog | null): string[] {
  if (!whys) return [];
  const lines: string[] = [];
  play.tricks.forEach((trick, t) => {
    trick.cards.forEach((played, i) => {
      const why = whys.cards[t * 4 + i];
      if (why) lines.push(`- Trick ${t + 1}, ${SEAT_NAME[played.seat]} ${formatCard(played.card)}: ${cardWhyText("en", why)}`);
    });
  });
  return lines;
}

/** A Markdown record of one deal: hands, bidding, every trick and the result. */
export function dealMarkdown(input: DealRecordInput): string {
  const { auction, play, score } = input;
  const parts: string[] = [];
  parts.push(`# Baize deal ${input.dealNumber}, seed ${input.seed}`);
  parts.push("");
  parts.push(`- Dealer: ${SEAT_NAME[auction.dealer]}`);
  parts.push(`- Vulnerable: ${vulText(input.vulnerable)}`);
  if (play) {
    const declarer = play.contract.declarer;
    parts.push(`- Contract: ${formatContract(play.contract)} by ${SEAT_NAME[declarer]}`);
    parts.push(`- Dummy: ${SEAT_NAME[play.dummy]}; opening lead by ${SEAT_NAME[leftOf(declarer)]}`);
  } else if (auction.passedOut) {
    parts.push("- Contract: passed out");
  }
  if (score) {
    parts.push(`- Result: ${score.resultText}`);
    if (score.contract) parts.push(`- Tricks won by declarer: ${score.tricksWonByDeclarer}`);
    if (score.honors) parts.push(`- Honours: ${score.honors.points} to ${score.honors.side === "NS" ? "North-South" : "East-West"} (${score.honors.reason})`);
    parts.push(
      `- Score: North-South ${score.below.NS} below and ${score.above.NS} above; East-West ${score.below.EW} below and ${score.above.EW} above`,
    );
  }
  parts.push(`- You sit South${play && play.contract.declarer === "S" ? " and also played North as dummy" : ""}. Your calls and cards are marked *.`);
  parts.push("");
  parts.push("## Hands at the start");
  parts.push("");
  parts.push(handsBlock(input.hands));
  parts.push("");
  parts.push("## Bidding");
  parts.push("");
  parts.push(auctionTable(auction, input.whys ?? null));
  if (play && play.tricks.length) {
    parts.push("");
    parts.push("## Play");
    parts.push("");
    parts.push(playTable(play));
    const reasons = cardReasons(play, input.whys ?? null);
    if (reasons.length) {
      parts.push("");
      parts.push("## Why the robots played each card");
      parts.push("");
      parts.push(...reasons);
    }
  }
  parts.push("");
  return parts.join("\n");
}

export function dealFileName(input: Pick<DealRecordInput, "seed" | "dealNumber">): string {
  return `baize-seed-${input.seed}-deal-${input.dealNumber}.md`;
}

