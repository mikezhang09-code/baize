import { describeCall, formatContract } from "../engine/auction";
import { formatCard, handDiagram, SUIT_GLYPH } from "../engine/cards";
import type { CallAdvice, CallMeaning, PlayAdvice } from "../engine/ai/coach";
import type { AuctionState, Card, PlayerView, Seat, Side, Suit } from "../engine/types";
import { SEATS } from "../engine/types";
import type { Lang } from "./i18n";

/**
 * The coach: Baize's own suggestion for the human's call or card, told in words,
 * and an optional longer explanation from Google's Gemini with the player's own key.
 *
 * Only what the player may see goes into the explanation request: their hand, dummy
 * once it is down, the auction and the cards played, never a hidden hand.
 */

export type Advice =
  | { kind: "call"; stamp: string; advice: CallAdvice }
  | { kind: "card"; stamp: string; advice: PlayAdvice };

export interface Explanation {
  stamp: string;
  state: "loading" | "done" | "error";
  text: string;
}

export const DEFAULT_GEMINI_MODEL = "gemini-3.8-flash";
const KEY_ITEM = "baize-gemini-key";
const MODEL_ITEM = "baize-gemini-model";

export interface GeminiSettings {
  key: string;
  model: string;
}

export function loadGemini(): GeminiSettings {
  try {
    return {
      key: localStorage.getItem(KEY_ITEM) ?? "",
      model: localStorage.getItem(MODEL_ITEM) || DEFAULT_GEMINI_MODEL,
    };
  } catch {
    return { key: "", model: DEFAULT_GEMINI_MODEL };
  }
}

export function saveGemini(settings: GeminiSettings): void {
  try {
    if (settings.key) localStorage.setItem(KEY_ITEM, settings.key);
    else localStorage.removeItem(KEY_ITEM);
    if (settings.model && settings.model !== DEFAULT_GEMINI_MODEL) localStorage.setItem(MODEL_ITEM, settings.model);
    else localStorage.removeItem(MODEL_ITEM);
  } catch {
    /* private mode: the key lasts until the page closes */
  }
}

/** A short key for the decision in front of the player, so stale advice is never shown. */
export function decisionStamp(auction: AuctionState | null, view: { tricks: unknown[]; currentTrick: unknown[] } | null): string {
  const calls = auction?.calls.length ?? 0;
  if (!view) return `bid:${calls}`;
  return `play:${view.tricks.length}:${view.currentTrick.length}`;
}

const SEAT_EN: Record<Seat, string> = { N: "North", E: "East", S: "South", W: "West" };
const SEAT_ZH: Record<Seat, string> = { N: "北", E: "东", S: "南", W: "西" };
const SUIT_EN: Record<Suit, string> = { S: "spades", H: "hearts", D: "diamonds", C: "clubs" };
const SUIT_ZH: Record<Suit, string> = { S: "黑桃", H: "红心", D: "方块", C: "梅花" };

function seatName(lang: Lang, seat: Seat): string {
  return lang === "zh" ? SEAT_ZH[seat] : SEAT_EN[seat];
}

function suitName(lang: Lang, suit: Suit): string {
  return lang === "zh" ? SUIT_ZH[suit] : SUIT_EN[suit];
}

function percent(share: number): string {
  return `${Math.round(share * 100)}%`;
}

function tricks(n: number): string {
  return n.toFixed(1);
}

function shape(lengths: Record<Suit, number>): string {
  return (["S", "H", "D", "C"] as Suit[]).map((suit) => `${SUIT_GLYPH[suit]}${lengths[suit]}`).join(" ");
}

function meaningText(lang: Lang, meaning: CallMeaning): string {
  const zh = lang === "zh";
  const suit = "suit" in meaning ? suitName(lang, meaning.suit) : "";
  switch (meaning.kind) {
    case "open-pass":
      return zh ? "不够开叫：不到 12 点，也没有达到二十法则或阻击的牌型。" : "Not enough to open: under 12 points, without the shape for the rule of 20 or a preempt.";
    case "open-1nt":
      return zh ? "1NT 表示 15–17 点的平均牌型。" : "1NT shows 15–17 points and a balanced hand.";
    case "open-2nt":
      return zh ? "开叫 2NT 表示 20–21 点的平均牌型。" : "A 2NT opening shows 20–21 points, balanced.";
    case "open-2c":
      return zh ? "2♣ 是强开叫，大约 22 点或更多。" : "2♣ is the strong opening, about 22 points or more.";
    case "open-weak-two":
      return zh ? `弱二：六张好的${suit}，大约 6–10 点。` : `A weak two: six good ${suit} and about 6–10 points.`;
    case "open-preempt":
      return zh ? `阻击：很长的${suit}，牌力不够开叫。它抢走对方的叫牌空间。` : `A preempt: long ${suit} and less than an opening hand. It takes bidding room from the opponents.`;
    case "open-major":
      return zh ? `一阶高花开叫保证五张以上${suit}和开叫牌力。` : `Opening a major promises five or more ${suit} and an opening hand.`;
    case "open-minor":
      return zh ? "没有五张高花时，开叫较长的低花。" : "With no five-card major, open the longer minor.";
    case "stayman":
      return zh ? "2♣ 是斯台曼，问同伴有没有四张高花。" : "2♣ is Stayman: it asks partner for a four-card major.";
    case "transfer":
      return zh ? `转叫：请同伴叫${suit}，表示你有五张以上${suit}。` : `A transfer: it asks partner to bid ${suit}, and shows five or more ${suit} in your hand.`;
    case "raise":
      return zh ? `支持同伴的${suit}。叫到哪一阶表示你的牌力。` : `Support for partner’s ${suit}. The level shows your strength.`;
    case "new-suit":
      return zh ? `新花色，表示${suit}有长度。` : `A new suit, showing length in ${suit}.`;
    case "rebid":
      return zh ? `再叫${suit}，表示这门花色更长。` : `Bidding ${suit} again shows extra length there.`;
    case "overcall":
      return zh ? `争叫：一门好的五张以上${suit}。` : `An overcall: a good suit of five or more ${suit}.`;
    case "notrump":
      return zh ? "无将：平均牌型，对方的花色有止张。" : "Notrump: a balanced hand with the opponents’ suits guarded.";
    case "takeout-double":
      return zh ? "技术性加倍：对方花色短，其他花色有支持，有开叫牌力。同伴必须叫牌。" : "A takeout double: short in their suit, support for the others, opening values. Partner must bid.";
    case "negative-double":
      return zh ? "否定性加倍：同伴开叫、对方争叫后，表示有四张未叫的高花。" : "A negative double: four cards in the unbid major, after partner opened and they overcalled.";
    case "double":
      return zh ? "加倍：按约定，这手牌在这里加倍。" : "Double: the agreement doubles here with this hand.";
    case "redouble":
      return zh ? "再加倍：你预计能做成，或表示有实力。" : "Redouble: you expect to make it, or show strength after their double.";
    case "pass":
      return zh ? "不叫：按约定，这手牌没有更多要表达的。" : "Pass: the agreement has nothing more to show with this hand.";
  }
}

/** Baize's own reasons for its suggested call, in the player's language. */
export function callLines(lang: Lang, advice: CallAdvice): string[] {
  const zh = lang === "zh";
  const lines = [
    zh
      ? `你的牌：${advice.hcp} 点，${shape(advice.lengths)}${advice.balanced ? "，平均牌型" : ""}。`
      : `Your hand: ${advice.hcp} points, ${shape(advice.lengths)}${advice.balanced ? ", balanced" : ""}.`,
    meaningText(lang, advice.meaning),
  ];
  if (advice.reaches === "game") lines.push(zh ? "这个叫品到达成局。" : "It reaches game.");
  if (advice.reaches === "small-slam") lines.push(zh ? "这是小满贯。" : "It bids a small slam.");
  if (advice.reaches === "grand-slam") lines.push(zh ? "这是大满贯。" : "It bids a grand slam.");
  return lines;
}

function roleText(lang: Lang, advice: PlayAdvice): string {
  const zh = lang === "zh";
  switch (advice.role) {
    case "only-card":
      return zh ? "这是唯一合规的牌。" : "It is your only legal card.";
    case "opening-lead":
      return zh ? "首攻。" : "The opening lead.";
    case "lead":
      return zh ? "由你领出这一墩。" : "You lead to this trick.";
    case "win":
      return zh ? "这张牌目前赢得这一墩。" : "It wins the trick for now.";
    case "partner-winning":
      return zh ? "你方已经在赢这一墩，不必再出大牌。" : "Your side is already winning this trick, so no need to spend a high card.";
    case "duck":
      return zh ? "这一墩不去争。" : "It does not try to win this trick.";
    case "ruff":
      return zh ? "你没有领出的花色，用将牌将吃。" : "You are out of the suit led, so trump it.";
    case "discard":
      return zh ? "你没有领出的花色，垫一张。" : "You are out of the suit led, so discard.";
  }
}

/** Baize's own reasons for its suggested card, in the player's language. */
export function playLines(lang: Lang, advice: PlayAdvice): string[] {
  const zh = lang === "zh";
  const lines = [roleText(lang, advice)];
  if (advice.source === "analysis" && advice.chosen) {
    const goal = advice.declaring ? (zh ? "做成定约" : "makes the contract") : zh ? "击垮定约" : "defeats the contract";
    lines.push(
      zh
        ? `白泽按叫牌和已出的牌，把看不到的牌发了 ${advice.layouts} 种可能，每种都算到底。这张牌在 ${percent(advice.chosen.success)} 的情况下${goal}，平均再拿 ${tricks(advice.chosen.tricks)} 墩。`
        : `Baize dealt the unseen cards ${advice.layouts} ways that fit the bidding and play so far, and solved each one. This card ${goal} in ${percent(advice.chosen.success)} of them and averages ${tricks(advice.chosen.tricks)} more tricks.`,
    );
    if (advice.nextBest) {
      lines.push(
        zh
          ? `次好的是 ${formatCard(advice.nextBest.card)}：${percent(advice.nextBest.success)}，平均 ${tricks(advice.nextBest.tricks)} 墩。`
          : `Next best, ${formatCard(advice.nextBest.card)}: ${percent(advice.nextBest.success)} and ${tricks(advice.nextBest.tricks)} tricks.`,
      );
    }
  } else if (advice.source === "rules") {
    lines.push(
      zh
        ? "最后十墩之前，白泽按打牌规则出牌，和机器人用的是同一套规则。"
        : "Before the last ten tricks, Baize goes by its card-play rules, the same ones the robots use.",
    );
  }
  const left = 13 - advice.declarerWon - advice.defendersWon;
  if (advice.declaring) {
    lines.push(
      zh
        ? `你方已拿 ${advice.declarerWon} 墩，还需要 ${advice.declarerNeeds} 墩，剩 ${left} 墩。`
        : `Your side has ${advice.declarerWon} tricks and needs ${advice.declarerNeeds} more, with ${left} to play.`,
    );
  } else {
    const defeat = Math.max(0, 14 - advice.target - advice.defendersWon);
    lines.push(
      zh
        ? `防守方已拿 ${advice.defendersWon} 墩，还要 ${defeat} 墩才能击垮定约，剩 ${left} 墩。`
        : `The defence has ${advice.defendersWon} tricks and needs ${defeat} more to defeat it, with ${left} to play.`,
    );
  }
  if (advice.voids.length > 0) {
    const list = advice.voids.map(({ seat, suit }) => `${seatName(lang, seat)} ${SUIT_GLYPH[suit]}`).join(zh ? "，" : ", ");
    lines.push(zh ? `已经垫牌或将吃（没有这门花色）：${list}。` : `Shown out: ${list}.`);
  }
  if (advice.hiddenTrumps !== null) {
    lines.push(
      advice.declaring
        ? zh
          ? `对方手里还有 ${advice.hiddenTrumps} 张将牌。`
          : `The opponents still hold ${advice.hiddenTrumps} trumps.`
        : zh
          ? `还有 ${advice.hiddenTrumps} 张你看不到的将牌没出。`
          : `${advice.hiddenTrumps} trumps you cannot see are still out.`,
    );
  }
  return lines;
}

/** The suggestion's headline, such as "1♠" or "K♠ from dummy". */
export function adviceTitle(lang: Lang, advice: Advice): string {
  if (advice.kind === "call") return describeCall(advice.advice.call);
  const card = formatCard(advice.advice.card);
  if (advice.advice.from === "S") return card;
  return lang === "zh" ? `明手的 ${card}` : `${card} from dummy`;
}

function handText(hand: Card[]): string {
  return handDiagram(hand).join("  ");
}

function auctionText(auction: AuctionState): string {
  if (auction.calls.length === 0) return `No calls yet; ${SEAT_EN[auction.dealer]} dealt.`;
  return auction.calls.map(({ seat, call }) => `${SEAT_EN[seat]} ${describeCall(call)}`).join(", ");
}

function vulText(vul: Record<Side, boolean>): string {
  if (vul.NS && vul.EW) return "Both sides vulnerable.";
  if (vul.NS) return "North–South (your side) vulnerable, East–West not.";
  if (vul.EW) return "East–West vulnerable, North–South (your side) not.";
  return "Neither side vulnerable.";
}

const AGREEMENT =
  "Agreement (Standard American, simplified): five-card majors, better minor, 1NT 15–17 balanced, Stayman and Jacoby transfers, " +
  "2NT opening 20–21, strong 2♣ with 2♦ waiting, weak twos and threes, takeout and negative doubles, 4NT asks for aces with a fit. Rubber bridge scoring.";

function task(lang: Lang, what: "call" | "card"): string {
  const language = lang === "zh" ? "Write in Simplified Chinese." : "Write in English.";
  const subject =
    what === "call"
      ? "Explain what the auction so far tells the player, what the suggested call shows partner, and the main alternative and why it is worse."
      : "Explain what the bidding and the play so far reveal about the hidden hands, the plan for the rest of the deal, and why the suggested card fits it. Mention the main alternative if it matters.";
  return [
    "You are a friendly bridge coach helping a learner at the table.",
    subject,
    "Baize's engine chose the suggestion; for a card it has solved many layouts double-dummy, so agree with it unless you see a clear error, and say so if you do.",
    "Do not claim to know any hidden card; infer only from the bidding and the cards played.",
    `${language} Keep it under 160 words. Plain sentences or a few short bullets; no headings or tables.`,
  ].join(" ");
}

/** The request for a call explanation: South's hand, the auction, and Baize's suggestion. */
export function callPrompt(lang: Lang, hand: Card[], auction: AuctionState, vul: Record<Side, boolean>, advice: CallAdvice): string {
  return [
    task(lang, "call"),
    "",
    "The player sits South; North is their partner.",
    AGREEMENT,
    vulText(vul),
    `Dealer: ${SEAT_EN[auction.dealer]}.`,
    `Auction so far: ${auctionText(auction)}`,
    `South's hand: ${handText(hand)}`,
    `Baize suggests: ${describeCall(advice.call)}. ${callLines("en", advice).join(" ")}`,
  ].join("\n");
}

/** The request for a card explanation, built only from what the player can see. */
export function playPrompt(lang: Lang, view: PlayerView, auction: AuctionState | null, vul: Record<Side, boolean> | null, advice: PlayAdvice): string {
  const contract = view.contract;
  const role =
    contract.declarer === "S"
      ? "South (the player) is declarer and plays North's cards too; North is dummy."
      : contract.declarer === "N"
        ? "North is declarer; South (the player) is dummy."
        : `South (the player) defends with partner North against ${SEAT_EN[contract.declarer]}.`;
  const lines = [
    task(lang, "card"),
    "",
    AGREEMENT,
    vul ? vulText(vul) : "",
    auction ? `Auction: ${auctionText(auction)}` : "",
    `Contract: ${formatContract(contract)} by ${SEAT_EN[contract.declarer]}${view.trump ? `, ${SUIT_EN[view.trump]} trumps` : ", notrump"}.`,
    role,
  ];
  view.tricks.forEach((trick, i) => {
    const cards = trick.cards.map(({ seat, card }) => `${SEAT_EN[seat]} ${formatCard(card)}`).join(", ");
    lines.push(`Trick ${i + 1}: ${cards}; won by ${SEAT_EN[trick.winner]}.`);
  });
  if (view.currentTrick.length > 0) {
    lines.push(`Current trick so far: ${view.currentTrick.map(({ seat, card }) => `${SEAT_EN[seat]} ${formatCard(card)}`).join(", ")}.`);
  }
  for (const seat of SEATS) {
    const hand = view.hands[seat];
    if (!hand) continue;
    const label = seat === view.dummy ? `${SEAT_EN[seat]} (dummy, face up)` : `${SEAT_EN[seat]} (the player's own hand)`;
    lines.push(`${label}: ${handText(hand)}`);
  }
  const hidden = SEATS.filter((seat) => !view.hands[seat]).map((seat) => SEAT_EN[seat]);
  lines.push(`Hidden from the player: ${hidden.join(" and ")}.`);
  lines.push(`To play now: ${SEAT_EN[view.turn]}.`);
  lines.push(`Baize suggests: ${formatCard(advice.card)}. ${playLines("en", advice).join(" ")}`);
  return lines.filter((line) => line !== "").join("\n");
}

export class GeminiError extends Error {}

const API = "https://generativelanguage.googleapis.com/v1beta/models";

interface GeminiReply {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } ; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  error?: { message?: string };
}

/** Ask Gemini, from the browser, with the player's own key. */
export async function askGemini(settings: GeminiSettings, prompt: string, signal?: AbortSignal): Promise<string> {
  const send = async (thinking: boolean): Promise<Response> =>
    fetch(`${API}/${encodeURIComponent(settings.model)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": settings.key },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        ...(thinking ? { generationConfig: { thinkingConfig: { thinkingLevel: "low" } } } : {}),
      }),
      signal,
    });
  let response = await send(true);
  let reply = (await response.json().catch(() => ({}))) as GeminiReply;
  // An older model without thinking levels: ask again without them.
  if (response.status === 400 && /thinking/i.test(reply.error?.message ?? "")) {
    response = await send(false);
    reply = (await response.json().catch(() => ({}))) as GeminiReply;
  }
  if (!response.ok) throw new GeminiError(reply.error?.message ?? `HTTP ${response.status}`);
  if (reply.promptFeedback?.blockReason) throw new GeminiError(`Blocked: ${reply.promptFeedback.blockReason}`);
  const parts = reply.candidates?.[0]?.content?.parts ?? [];
  const text = parts
    .filter((part) => !part.thought)
    .map((part) => part.text ?? "")
    .join("")
    .trim();
  if (!text) throw new GeminiError("Empty reply");
  return text;
}

/** Check that a key works with the model, without spending tokens. */
export async function checkGemini(settings: GeminiSettings): Promise<void> {
  const response = await fetch(`${API}/${encodeURIComponent(settings.model)}`, {
    headers: { "x-goog-api-key": settings.key },
  });
  if (response.ok) return;
  const reply = (await response.json().catch(() => ({}))) as GeminiReply;
  throw new GeminiError(reply.error?.message ?? `HTTP ${response.status}`);
}
