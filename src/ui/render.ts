import { describeCall, formatContract, legalCalls, turnOf } from "../engine/auction";
import { cardKey, formatCard, formatRank, handDiagram, isRed, SUIT_GLYPH } from "../engine/cards";
import { legalPlays as legalCards } from "../engine/play";
import { totals } from "../engine/rubber";
import type { Call, Card, Seat, Strain, Suit } from "../engine/types";
import { SEATS } from "../engine/types";
import { adviceTitle, callLines, decisionStamp, followUpsLeft, keyOf, MAX_QUESTION, modelChoices, modelOf, playLines, providerOf, PROVIDERS, type Advice, type Explanation } from "./coach";
import { archiveOverlay, practiceResultOverlay } from "./archiveView";
import { agreementOverlay, rulesOverlay } from "./guides";
import { copy, fill, type Lang } from "./i18n";
import { whyText } from "./why";
import type { Why } from "../engine/ai/why";
import type { Model } from "./model";
import { playbookOverlay } from "./playbook";
import { tutorialOverlay } from "./tutorial";
import { turnFor, type Turn } from "../online/rotate";
import { friendsOverlay, lobbyPage, occupantLabel, onlineDealName, onlineHeaderNote, onlinePracticeResultOverlay, requestOverlay, seatsOverlay, tableShareUrl } from "./onlineView";

/**
 * At a table shared online the view is turned so the player sits at the bottom. While
 * drawing, this maps each seat on screen back to its real compass seat for labels.
 */
let turned: Turn | null = null;

/** The real compass letter of a seat drawn on screen. */
function letter(seat: Seat): Seat {
  return turned ? turned.toTable[seat] : seat;
}

/** Side names in a label, swapped for a player sitting East or West. */
function sidesIn(label: string): string {
  if (!turned?.swap) return label;
  const swap: Record<string, string> = { NS: "EW", EW: "NS", "南北": "东西", "东西": "南北", "North–South": "East–West", "East–West": "North–South" };
  return label.replace(/North–South|East–West|NS|EW|南北|东西/g, (found) => swap[found] ?? found);
}

/** The real name of a side drawn on screen as NS or EW. */
function sideLabel(side: "NS" | "EW"): string {
  if (!turned?.swap) return side;
  return side === "NS" ? "EW" : "NS";
}

/** Someone at an online table with no seat: they see the table but decide nothing. */
export function watching(model: Model): boolean {
  return !!model.online && model.online.view?.you === null;
}

export function humanMayPlay(model: Model, seat: Seat): boolean {
  const play = model.play;
  if (watching(model)) return false;
  if (!play || (model.phase !== "play" && model.phase !== "resolve")) return false;
  if (play.dummy === "S") return false;
  if (play.contract.declarer === "S") return seat === "S" || seat === play.dummy;
  return seat === "S";
}

export function playableSeat(model: Model): Seat | null {
  if (model.phase !== "play" || !model.play) return null;
  const seat = model.play.turn;
  return humanMayPlay(model, seat) ? seat : null;
}

const PIPS: Record<number, [number, number, boolean][]> = {
  2: [[50, 20, false], [50, 80, true]],
  3: [[50, 18, false], [50, 50, false], [50, 82, true]],
  4: [[32, 20, false], [68, 20, false], [32, 80, true], [68, 80, true]],
  5: [[32, 18, false], [68, 18, false], [50, 50, false], [32, 82, true], [68, 82, true]],
  6: [[32, 16, false], [68, 16, false], [32, 50, false], [68, 50, false], [32, 84, true], [68, 84, true]],
  7: [[32, 15, false], [68, 15, false], [50, 33, false], [32, 50, false], [68, 50, false], [32, 85, true], [68, 85, true]],
  8: [[32, 14, false], [68, 14, false], [50, 32, false], [32, 46, false], [68, 46, false], [50, 68, true], [32, 86, true], [68, 86, true]],
  9: [[32, 13, false], [68, 13, false], [32, 31, false], [68, 31, false], [50, 50, false], [32, 69, true], [68, 69, true], [32, 87, true], [68, 87, true]],
  10: [[32, 12, false], [68, 12, false], [50, 27, false], [32, 38, false], [68, 38, false], [32, 62, true], [68, 62, true], [50, 73, true], [32, 88, true], [68, 88, true]],
};

function seatName(lang: Lang, seat: Seat): string {
  const text = copy(lang);
  return { N: text.north, E: text.east, S: text.south, W: text.west }[letter(seat)];
}

function roleName(lang: Lang, seat: Seat): string {
  const text = copy(lang);
  return seat === "S" ? text.you : seat === "N" ? text.partner : text.opponent;
}

function esc(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
}

function suitClass(suit: Suit): string {
  return isRed(suit) ? "red" : "black";
}

function cardHtml(
  card: Card,
  opts: { mini?: boolean; roomy?: boolean; playable?: boolean; selected?: boolean; dim?: boolean; trump?: boolean; gap?: boolean; index?: number },
): string {
  const classes = [
    "card",
    suitClass(card.suit),
    opts.mini ? "mini" : "",
    opts.roomy ? "roomy" : "",
    opts.selected ? "selected" : "",
    opts.dim ? "dim" : "",
    opts.playable ? "hot" : "",
    opts.trump ? "trump" : "",
    opts.gap ? "gap" : "",
  ].filter(Boolean);
  const glyph = SUIT_GLYPH[card.suit];
  const rank = formatRank(card.rank);
  const tag = opts.playable ? "button" : "div";
  const action = opts.playable ? ` type="button" data-action="card" data-key="${cardKey(card)}"` : "";
  const delay = opts.index !== undefined ? ` style="--i:${opts.index}"` : "";
  let center = "";
  if (opts.mini) {
    center = `<span class="mini-suit">${glyph}</span>`;
  } else if (card.rank >= 11) {
    const face = card.rank === 14 ? "A" : card.rank === 13 ? "K" : card.rank === 12 ? "Q" : "J";
    center = `<span class="court"><b>${face}</b><small>${glyph}</small></span>`;
  } else {
    const pips = PIPS[card.rank] ?? [];
    center = `<span class="pips">${pips
      .map(([x, y, flip]) => `<i class="${flip ? "flip" : ""}" style="left:${x}%;top:${y}%">${glyph}</i>`)
      .join("")}</span>`;
  }
  return `<${tag} class="${classes.join(" ")}"${action}${delay} aria-label="${esc(rank)} ${esc(glyph)}">
    <span class="corner tl"><b>${rank}</b><i>${glyph}</i></span>
    ${center}
    <span class="corner br"><b>${rank}</b><i>${glyph}</i></span>
  </${tag}>`;
}

function backStack(count: number, label: string): string {
  return `<div class="stack" aria-label="${esc(label)}, ${count} cards"><i></i><i></i><i></i><em>${count}</em></div>`;
}

function visibleCards(model: Model, seat: Seat): Card[] {
  if (model.phase === "play" || model.phase === "resolve") return model.play?.hands[seat] ?? [];
  const original = model.hands?.[seat] ?? [];
  const play = model.play;
  if ((model.phase === "result" || model.phase === "done") && play && play.tricks.length > 0) {
    const index = Math.min(Math.max(model.reviewTrick, 0), play.tricks.length - 1);
    const gone = new Set<string>();
    for (let i = 0; i < index; i++) {
      for (const played of play.tricks[i]!.cards) gone.add(cardKey(played.card));
    }
    return original.filter((card) => !gone.has(cardKey(card)));
  }
  return original;
}

function reviewedTrick(model: Model): { index: number; total: number } | null {
  const play = model.play;
  if (!play || play.tricks.length === 0) return null;
  if (model.phase !== "result" && model.phase !== "done") return null;
  const total = play.tricks.length;
  const index = Math.min(Math.max(model.reviewTrick, 0), total - 1);
  return { index, total };
}

function handCardList(model: Model, seat: Seat, mini: boolean, roomy = false): { cards: Card[]; html: string[] } {
  // Blank cards stand for a hand this player may not see; they are never drawn face up.
  const cards = visibleCards(model, seat).filter((card) => card.rank !== 0);
  const trump = model.play && model.play.trump ? model.play.trump : null;
  const active = playableSeat(model) === seat;
  const legal = new Set(active && model.play ? legalCards(model.play, seat).map(cardKey) : []);
  let last: Suit | null = null;
  const html = cards.map((card, index) => {
    const gap = last !== null && last !== card.suit;
    last = card.suit;
    const key = cardKey(card);
    const playable = active && legal.has(key);
    return cardHtml(card, {
      mini,
      roomy,
      playable,
      selected: model.selected === key,
      dim: active && !playable,
      trump: trump === card.suit,
      gap,
      index: mini && !roomy ? undefined : index,
    });
  });
  return { cards, html };
}

function handCards(model: Model, seat: Seat, mini: boolean, roomy = false): string {
  return handCardList(model, seat, mini, roomy).html.join("");
}

/** Lengths of the runs of one suit, in the order the hand is shown. */
export function suitRuns(cards: Card[]): number[] {
  const runs: number[] = [];
  let last: Suit | null = null;
  for (const card of cards) {
    if (card.suit === last) runs[runs.length - 1]! += 1;
    else runs.push(1);
    last = card.suit;
  }
  return runs;
}

/** Where to break a hand into two rows on a narrow screen: after this many suits, keeping the longer row short. */
export function rowSplit(runs: number[]): number {
  if (runs.length < 2) return runs.length;
  const total = runs.reduce((a, b) => a + b, 0);
  let best = 1;
  let bestSize = Infinity;
  let first = 0;
  for (let i = 1; i < runs.length; i++) {
    first += runs[i - 1]!;
    const size = Math.max(first, total - first);
    if (size < bestSize) {
      bestSize = size;
      best = i;
    }
  }
  return best;
}

/** Fan sizes for the stylesheet: cards in the hand and suit breaks, so the fan always fits its width. */
function fanVars(count: number, breaks: number, prefix: "n" | "r"): string {
  return prefix === "n" ? `--n:${Math.max(count, 1)};--ng:${breaks}` : `--rn:${Math.max(count, 1)};--rg:${breaks}`;
}

function southFan(model: Model): string {
  if (model.phase === "shuffle") {
    const backs = Array.from({ length: 13 }, () => `<div class="card back"></div>`).join("");
    return `<div class="fan" style="${fanVars(13, 0, "n")}"><div class="fan-row" style="${fanVars(13, 0, "r")}">${backs}</div></div>`;
  }
  const { cards, html } = handCardList(model, "S", false);
  const runs = suitRuns(cards);
  const split = rowSplit(runs);
  const firstCount = runs.slice(0, split).reduce((a, b) => a + b, 0);
  const rows = [
    { html: html.slice(0, firstCount), runs: runs.slice(0, split) },
    { html: html.slice(firstCount), runs: runs.slice(split) },
  ].filter((row) => row.html.length > 0);
  const body = rows
    .map((row) => `<div class="fan-row" style="${fanVars(row.html.length, Math.max(0, row.runs.length - 1), "r")}">${row.html.join("")}</div>`)
    .join("");
  return `<div class="fan" style="${fanVars(cards.length, Math.max(0, runs.length - 1), "n")}">${body}</div>`;
}

function seatBlock(model: Model, seat: Seat, where: "north" | "east" | "west"): string {
  const vul = model.vulAtDeal?.[seat === "N" || seat === "S" ? "NS" : "EW"] ?? false;
  const dealer = model.auction?.dealer === seat;
  const turn = (model.phase === "bid" && model.auction && !model.auction.finished && turnOf(model.auction) === seat) ||
    ((model.phase === "play" || model.phase === "resolve") && model.play?.turn === seat);
  const review = model.phase === "result" || model.phase === "done";
  const dummy = review || (model.play?.dummy === seat && !!model.play.dummyVisible);
  const acting = playableSeat(model) === seat;
  const count = visibleCards(model, seat).length;
  const shown = visibleCards(model, seat);
  const cards = dummy
    ? `<div class="dummy ${where}${acting ? " roomy" : ""}" style="${fanVars(shown.length, Math.max(0, suitRuns(shown).length - 1), "n")}">${handCards(model, seat, true, acting)}</div>`
    : backStack(count, seatName(model.lang, seat));
  return `<div class="seat ${where} ${turn ? "turn" : ""}">
    <div class="plaque ${vul ? "vul" : ""}">
      <span>${seatName(model.lang, seat)}</span>
      <small>${esc(occupantLabel(model, seat) ?? roleName(model.lang, seat))}</small>
      ${dealer ? `<i class="chip">D</i>` : ""}
      ${vul ? `<b>${copy(model.lang).vul}</b>` : ""}
    </div>
    ${cards}
  </div>`;
}

function latestCalls(model: Model): Record<Seat, { call: Call; index: number } | null> {
  const found: Record<Seat, { call: Call; index: number } | null> = { N: null, E: null, S: null, W: null };
  if (!model.auction) return found;
  model.auction.calls.forEach((entry, index) => {
    found[entry.seat] = { call: entry.call, index };
  });
  return found;
}

/** The robot's reason for a call ("c3") or card ("p17"), if it kept one. */
function whyAt(model: Model, ref: string): Why | null {
  const index = Number(ref.slice(1));
  if (!Number.isInteger(index) || index < 0) return null;
  if (ref.startsWith("c")) return model.whys?.calls[index] ?? null;
  if (ref.startsWith("p")) return model.whys?.cards[index] ?? null;
  return null;
}

/** Attributes that make a robot's call or card open its "Why?" note when tapped. */
function whyAttrs(model: Model, ref: string): string {
  if (!whyAt(model, ref)) return "";
  const open = model.whyOpen === ref;
  return ` data-action="why" data-why="${ref}" role="button" tabindex="0" aria-expanded="${open}" aria-label="${esc(copy(model.lang).whyAsk)}"`;
}

/** Who made a call or played a card, and what it was, for the note's heading. */
function whySubject(model: Model, ref: string): { seat: Seat; label: string } | null {
  const index = Number(ref.slice(1));
  if (ref.startsWith("c")) {
    const entry = model.auction?.calls[index];
    return entry ? { seat: entry.seat, label: spokenCall(entry.call, model.lang) } : null;
  }
  const play = model.play;
  if (!play) return null;
  const trick = Math.floor(index / 4);
  const cards = trick < play.tricks.length ? play.tricks[trick]!.cards : trick === play.tricks.length ? play.currentTrick : [];
  const played = cards[index % 4];
  return played ? { seat: played.seat, label: formatCard(played.card) } : null;
}

function whyNote(model: Model): string {
  const ref = model.whyOpen;
  if (!ref) return "";
  const why = whyAt(model, ref);
  const subject = whySubject(model, ref);
  if (!why || !subject) return "";
  const text = copy(model.lang);
  return `<div class="why-note" role="status">
    <p><b>${esc(seatName(model.lang, subject.seat))} · ${esc(subject.label)}</b> ${esc(whyText(model.lang, why))}</p>
    <button type="button" class="why-close" data-action="why-close" aria-label="${esc(text.whyClose)}">×</button>
  </div>`;
}

function spokenCall(call: Call, lang: Lang): string {
  const text = copy(lang);
  if (call.type === "pass") return text.pass;
  if (call.type === "double") return text.double;
  if (call.type === "redouble") return text.redouble;
  return describeCall(call);
}

function callTile(call: Call | null, lang: Lang, why = ""): string {
  if (!call) return `<div class="call-tile empty">·</div>`;
  const kind = call.type === "pass" ? "pass" : call.type === "double" ? "x" : call.type === "redouble" ? "xx" : call.type === "bid" && isRedStrain(call.strain) ? "red" : "black";
  return `<div class="call-tile ${kind}${why ? " why-tap" : ""}"${why}>${esc(spokenCall(call, lang))}</div>`;
}

function isRedStrain(strain: Strain): boolean {
  return strain === "H" || strain === "D";
}

function center(model: Model): string {
  const showPlay = model.play && (model.phase === "play" || model.phase === "resolve" || model.phase === "result" || model.phase === "done");
  if (showPlay && model.play) {
    const reviewed = reviewedTrick(model);
    const shown = reviewed ? model.play.tricks[reviewed.index] : model.phase === "play" ? null : model.play.tricks[model.play.tricks.length - 1];
    const trick = shown ? shown.cards : model.play.currentTrick;
    const winner = shown ? shown.winner : null;
    const shownIndex = shown ? model.play.tricks.indexOf(shown) : model.play.tricks.length;
    const bySeat = new Map(trick.map((play, i) => [play.seat, { play, ref: `p${shownIndex * 4 + i}` }]));
    const slot = (seat: Seat) => {
      const found = bySeat.get(seat);
      const why = found ? whyAttrs(model, found.ref) : "";
      const body = found ? cardHtml(found.play.card, { mini: true }) : `<div class="slot-ghost"></div>`;
      return `<div class="slot ${seat.toLowerCase()} ${winner === seat ? "won" : ""}${why ? " why-tap" : ""}"${why}>${body}</div>`;
    };
    const ns = (model.play.tricksWon.N ?? 0) + (model.play.tricksWon.S ?? 0);
    const ew = (model.play.tricksWon.E ?? 0) + (model.play.tricksWon.W ?? 0);
    const contract = formatContract(model.play.contract);
    const text = copy(model.lang);
    return `<div class="center">
      ${slot("N")}${slot("E")}${slot("S")}${slot("W")}
      <p class="contract-pill">${esc(fill(text.contractLine, { contract, seat: letter(model.play.contract.declarer) }))}<br><span>${sideLabel("NS")} ${ns} · ${sideLabel("EW")} ${ew}</span></p>
    </div>`;
  }
  const text = copy(model.lang);
  const calls = latestCalls(model);
  const pill = model.auction && turnOf(model.auction) === "S" && model.auction.calls.length === 0
    ? text.yourOpening
    : model.auction?.calls.length
      ? text.auctionNow
      : text.waitingFirst;
  return `<div class="center bidding">
    ${SEATS.map((seat) => {
      const latest = calls[seat];
      return `<div class="slot ${seat.toLowerCase()}">${callTile(latest?.call ?? null, model.lang, latest ? whyAttrs(model, `c${latest.index}`) : "")}</div>`;
    }).join("")}
    <p class="contract-pill">${esc(pill)}</p>
  </div>`;
}

function auctionRows(model: Model): string {
  if (!model.auction) return "";
  const dealerIndex = SEATS.indexOf(model.auction.dealer);
  const text = copy(model.lang);
  const cells: ({ label: string; why: string } | null)[] = Array.from({ length: dealerIndex }, () => null);
  model.auction.calls.forEach((entry, index) => cells.push({ label: spokenCall(entry.call, model.lang), why: whyAttrs(model, `c${index}`) }));
  while (cells.length % 4 !== 0) cells.push(null);
  const rows: string[] = [];
  for (let i = 0; i < cells.length; i += 4) {
    rows.push(`<tr>${cells.slice(i, i + 4).map((cell) => {
      const classes = [cell?.label === text.pass ? "pass" : "", cell?.why ? "why-tap" : ""].filter(Boolean).join(" ");
      return `<td class="${classes}"${cell?.why ?? ""}>${cell ? esc(cell.label) : ""}</td>`;
    }).join("")}</tr>`);
  }
  if (rows.length === 0) rows.push(`<tr><td colspan="4" class="quiet">${esc(text.noCalls)}</td></tr>`);
  return `<table class="auction"><thead><tr>${SEATS.map((seat) => `<th>${letter(seat)}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table>`;
}

function biddingBox(model: Model): string {
  if (watching(model) || model.phase !== "bid" || !model.auction || model.auction.finished || turnOf(model.auction) !== "S") {
    return "";
  }
  const legal = legalCalls(model.auction);
  const allowed = new Set(legal.filter((call) => call.type === "bid").map((call) => (call.type === "bid" ? `${call.level}${call.strain}` : "")));
  const canX = legal.some((call) => call.type === "double");
  const canXX = legal.some((call) => call.type === "redouble");
  const strains: Strain[] = ["C", "D", "H", "S", "NT"];
  const rows = [];
  for (let level = 1; level <= 7; level++) {
    const buttons = strains.map((strain) => {
      const ok = allowed.has(`${level}${strain}`);
      const red = strain === "H" || strain === "D" ? " red" : "";
      const label = strain === "NT" ? "NT" : SUIT_GLYPH[strain];
      const hint = suggestedCall(model) === `${level}${strain}` ? " suggested" : "";
      return `<button type="button" class="bid${red}${hint}" data-action="bid" data-level="${level}" data-strain="${strain}" ${ok ? "" : "disabled"}>${level}${label}</button>`;
    });
    rows.push(`<span class="lvl">${level}</span>${buttons.join("")}`);
  }
  const text = copy(model.lang);
  return `<div class="bidding-box">
    <p>${esc(text.yourCall)}</p>
    <div class="grid">${rows.join("")}</div>
    ${callButtons(model.lang, canX, canXX, suggestedCall(model))}
  </div>`;
}

function callButtons(lang: Lang, canX: boolean, canXX: boolean, suggested: string | null = null): string {
  const text = copy(lang);
  const hint = (kind: string) => (suggested === kind ? " suggested" : "");
  return `<div class="calls">
      <button type="button" class="pass${hint("pass")}" data-action="call" data-call="pass">${esc(text.pass)}</button>
      <button type="button" class="double${hint("double")}" data-action="call" data-call="double" ${canX ? "" : "disabled"}>${esc(text.double)}</button>
      <button type="button" class="redouble${hint("redouble")}" data-action="call" data-call="redouble" ${canXX ? "" : "disabled"}>${esc(text.redouble)}</button>
    </div>`;
}

/** The suggestion for the decision in front of the player, or null if there is none or it is stale. */
export function liveAdvice(model: Model): Advice | null {
  const advice = model.advice;
  if (!advice) return null;
  const now = model.phase === "bid" ? decisionStamp(model.auction, null) : model.phase === "play" ? decisionStamp(model.auction, model.play) : "";
  return advice.stamp === now ? advice : null;
}

/** The suggested call as the bidding box names it: "1S", "pass", "double" or "redouble". */
function suggestedCall(model: Model): string | null {
  const advice = liveAdvice(model);
  if (!advice || advice.kind !== "call") return null;
  const call = advice.advice.call;
  return call.type === "bid" ? `${call.level}${call.strain}` : call.type;
}

/** Explanation text from the AI model: escaped, with paragraphs, simple bullets and **bold** kept. */
function explanationHtml(text: string): string {
  const inline = (line: string) => esc(line).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  const blocks: string[] = [];
  let bullets: string[] = [];
  const flush = () => {
    if (bullets.length) blocks.push(`<ul>${bullets.map((item) => `<li>${inline(item)}</li>`).join("")}</ul>`);
    bullets = [];
  };
  for (const raw of text.split(/\n/)) {
    const line = raw.trim();
    const bullet = /^[-*•]\s+(.*)$/.exec(line);
    if (bullet) {
      bullets.push(bullet[1]!);
      continue;
    }
    flush();
    if (line) blocks.push(`<p>${inline(line.replace(/^#+\s*/, ""))}</p>`);
  }
  flush();
  return blocks.join("");
}

/** The Suggest button, above your hand whenever a decision is yours. */
function coachBar(model: Model, yourTurn: boolean): string {
  if (!yourTurn || liveAdvice(model)) return "";
  const text = copy(model.lang);
  return `<div class="coach-bar"><button type="button" class="coach-ask" data-action="suggest" ${model.coachBusy ? "disabled" : ""}>${esc(model.coachBusy ? text.suggesting : text.suggest)}</button></div>`;
}

/**
 * The suggestion and its reasons. It is drawn twice: at the top of the side column on
 * wide screens, where it leaves your hand in view, and above your hand on narrow ones.
 */
function coachPanel(model: Model, where: "dock" | "rail"): string {
  const text = copy(model.lang);
  const advice = liveAdvice(model);
  if (!advice) return "";
  const lines = advice.kind === "call" ? callLines(model.lang, advice.advice) : playLines(model.lang, advice.advice);
  const title = adviceTitle(model.lang, advice);
  const act =
    advice.kind === "call"
      ? `<button type="button" class="primary" data-action="bid-suggested">${esc(fill(text.bidIt, { call: describeCall(advice.advice.call) }))}</button>`
      : "";
  const explanation = model.explanation && model.explanation.stamp === advice.stamp ? model.explanation : null;
  const provider = providerOf(model.ai.provider).label;
  let ai = "";
  if (explanation?.state === "loading") ai = `<p class="coach-wait">${esc(fill(text.explaining, { provider }))}</p>`;
  else if (explanation?.state === "done") ai = followUps(model, explanation, where);
  else if (explanation?.state === "error") ai = `<p class="coach-error">${esc(fill(text.keyFailed, { error: explanation.text }))}</p>`;
  const explainButton = !explanation || explanation.state === "error"
    ? keyOf(model.ai)
      ? `<button type="button" data-action="explain">${esc(fill(text.explain, { provider }))}</button>`
      : `<button type="button" data-action="open-coach">${esc(text.addKey)}</button>`
    : "";
  return `<section class="coach-panel in-${where}"${where === "dock" ? ` aria-live="polite"` : ""}>
    <header><strong>${esc(fill(text.suggestTitle, { move: title }))}</strong><button type="button" class="coach-hide" data-action="hide-advice">${esc(text.hideAdvice)}</button></header>
    <ul>${lines.map((line) => `<li>${esc(line)}</li>`).join("")}</ul>
    ${ai}
    <div class="coach-actions">${act}${explainButton}</div>
  </section>`;
}

/**
 * The conversation under the coach's explanation: the player's questions, the answers,
 * and a box for the next question while there is room for one.
 */
function followUps(model: Model, explanation: Explanation, where: "dock" | "rail"): string {
  const text = copy(model.lang);
  const provider = providerOf(model.ai.provider).label;
  const turns = (explanation.turns ?? [])
    .map(({ question, answer }) => {
      const reply = answer === null ? "" : `<div class="coach-answer">${explanationHtml(answer)}</div>`;
      return `<p class="coach-q">${esc(question)}</p>${reply}`;
    })
    .join("");
  const first = `<div class="coach-answer">${explanationHtml(explanation.text)}</div>`;
  const wait = explanation.asking ? `<p class="coach-wait">${esc(fill(text.explaining, { provider }))}</p>` : "";
  const error = explanation.askError ? `<p class="coach-error">${esc(fill(text.keyFailed, { error: explanation.askError }))}</p>` : "";
  const left = followUpsLeft(explanation);
  const form = left === 0
    ? `<p class="coach-note">${esc(text.followUpLimit)}</p>`
    : `<div class="coach-ask-row">
        <input class="coach-question" data-where="${where}" type="text" maxlength="${MAX_QUESTION}" autocomplete="off"
          enterkeyhint="send" aria-label="${esc(text.followUpLabel)}" placeholder="${esc(text.followUpPlaceholder)}"
          value="${esc(model.coachDraft)}" ${explanation.asking ? "disabled" : ""} />
        <button type="button" data-action="ask-coach" ${explanation.asking ? "disabled" : ""}>${esc(text.followUpSend)}</button>
      </div>`;
  return `<div class="coach-chat"><div class="coach-ai coach-thread">${first}${turns}${wait}${error}</div>${form}</div>`;
}

/** A list to pick from once the provider has listed its models; a box to type in until then. */
function modelField(model: Model): string {
  const text = copy(model.lang);
  const ai = model.ai;
  const provider = providerOf(ai.provider);
  const current = modelOf(ai);
  if (!model.aiModels.length) {
    return `<label class="field">${esc(text.modelLabel)}
      <input id="ai-model" autocomplete="off" spellcheck="false" value="${esc(current)}" placeholder="${esc(provider.defaultModel)}" />
    </label>
    <p class="field-help">${esc(text.modelPickHelp)}</p>`;
  }
  const options = modelChoices(model.aiModels, current, provider.defaultModel).map((id) => {
    const notes = [
      id === provider.defaultModel ? text.modelDefault : "",
      model.aiModels.includes(id) ? "" : text.modelNotListed,
    ].filter(Boolean);
    const label = notes.length ? `${id} (${notes.join(", ")})` : id;
    return `<option value="${esc(id)}"${id === current ? " selected" : ""}>${esc(label)}</option>`;
  });
  // With nothing picked yet and no default, ask for a pick rather than quietly choosing the first.
  const prompt = current ? "" : `<option value="" selected disabled>${esc(text.modelMissing)}</option>`;
  return `<label class="field">${esc(text.modelLabel)}
      <select id="ai-model">${prompt}${options.join("")}</select>
    </label>`;
}

export function coachOverlay(model: Model): string {
  const text = copy(model.lang);
  const ai = model.ai;
  const provider = providerOf(ai.provider);
  const status = model.keyStatus
    ? `<p class="key-status ${model.keyStatus.tone}" role="status">${esc(model.keyStatus.text)}</p>`
    : "";
  return `<div class="overlay"><article class="sheet coach-sheet">
    <p class="eyebrow">${esc(text.coachEyebrow)}</p>
    <h2>${esc(text.coachTitle)}</h2>
    <p>${esc(text.coachLede)}</p>
    <p class="field-label">${esc(text.providerLabel)}</p>
    <div class="provider-pick" role="radiogroup" aria-label="${esc(text.providerLabel)}">
      ${PROVIDERS.map((entry) => `<button type="button" role="radio" aria-checked="${entry.id === ai.provider}" class="${entry.id === ai.provider ? "on" : ""}" data-action="ai-provider" data-provider="${entry.id}">${esc(entry.label)}</button>`).join("")}
    </div>
    ${
      provider.id === "custom"
        ? `<label class="field">${esc(text.baseUrlLabel)}
      <input id="ai-base" type="url" autocomplete="off" spellcheck="false" value="${esc(ai.baseUrl)}" placeholder="https://…/v1" />
    </label>`
        : ""
    }
    <label class="field">${esc(fill(text.keyLabel, { provider: provider.label }))}
      <input id="ai-key" type="password" autocomplete="off" spellcheck="false" value="${esc(keyOf(ai))}" />
    </label>
    ${provider.keyUrl ? `<p class="field-help"><a href="${provider.keyUrl}" target="_blank" rel="noopener noreferrer">${esc(fill(text.keyHelp, { provider: provider.label }))}</a></p>` : ""}
    ${modelField(model)}
    ${
      provider.id === "custom"
        ? ""
        : `<label class="field">${esc(text.relayLabel)}
      <input id="ai-relay" type="url" autocomplete="off" spellcheck="false" value="${esc(ai.relay)}" placeholder="https://…" />
    </label>
    <p class="field-help">${esc(text.relayHelp)}</p>`
    }
    <div class="sheet-actions">
      <button type="button" class="primary" data-action="coach-save">${esc(text.saveKey)}</button>
      <button type="button" data-action="coach-check">${esc(text.checkKey)}</button>
      ${keyOf(ai) ? `<button type="button" data-action="coach-remove">${esc(text.removeKey)}</button>` : ""}
      <button type="button" data-action="close-coach">${esc(model.phase === "intro" ? text.close : text.backToTable)}</button>
    </div>
    ${status}
    <h3>${esc(text.privacyTitle)}</h3>
    <p>${esc(text.privacyKey)}</p>
    <p>${esc(text.privacyCards)}</p>
  </article></div>`;
}

/**
 * The bidding box for small screens, shown above South's hand: tap a level, then a strain.
 * It opens on the cheapest level you may bid, so the usual bid is one tap.
 */
export function compactBids(model: Model): string {
  if (watching(model) || model.phase !== "bid" || !model.auction || model.auction.finished || turnOf(model.auction) !== "S") return "";
  const legal = legalCalls(model.auction);
  const allowed = new Set(legal.filter((call) => call.type === "bid").map((call) => (call.type === "bid" ? `${call.level}${call.strain}` : "")));
  const canX = legal.some((call) => call.type === "double");
  const canXX = legal.some((call) => call.type === "redouble");
  const strains: Strain[] = ["C", "D", "H", "S", "NT"];
  const open = [1, 2, 3, 4, 5, 6, 7].filter((level) => strains.some((strain) => allowed.has(`${level}${strain}`)));
  const level = model.bidLevel && open.includes(model.bidLevel) ? model.bidLevel : open[0];
  const levels = [1, 2, 3, 4, 5, 6, 7]
    .map((n) => `<button type="button" class="lvl-pick${n === level ? " on" : ""}" data-action="bid-level" data-level="${n}" ${open.includes(n) ? "" : "disabled"} aria-pressed="${n === level}">${n}</button>`)
    .join("");
  const strainRow = level
    ? strains
        .map((strain) => {
          const ok = allowed.has(`${level}${strain}`);
          const red = strain === "H" || strain === "D" ? " red" : "";
          const label = strain === "NT" ? "NT" : SUIT_GLYPH[strain];
          const hint = suggestedCall(model) === `${level}${strain}` ? " suggested" : "";
          return `<button type="button" class="bid${red}${hint}" data-action="bid" data-level="${level}" data-strain="${strain}" ${ok ? "" : "disabled"}>${level}${label}</button>`;
        })
        .join("")
    : "";
  return `<div class="bid-pad">
    ${open.length ? `<div class="bid-levels">${levels}</div><div class="bid-strains">${strainRow}</div>` : ""}
    ${callButtons(model.lang, canX, canXX, suggestedCall(model))}
  </div>`;
}

function scorePad(model: Model): string {
  if (!model.rubber) return "";
  const total = totals(model.rubber);
  const below = model.rubber.below;
  const meter = (side: "NS" | "EW") => `<span style="width:${Math.min(100, below[side])}%"></span>`;
  const dots = (n: number) => "●".repeat(n) + "○".repeat(Math.max(0, 2 - n));
  const rows = model.history
    .map((row) => {
      const ns = row.ns ? (row.ns > 0 ? `+${row.ns}` : `${row.ns}`) : "";
      const ew = row.ew ? (row.ew > 0 ? `+${row.ew}` : `${row.ew}`) : "";
      return `<tr class="${row.game ? "game" : ""}"><td>${row.deal}</td><td>${esc(row.text)}</td><td>${ns}</td><td>${ew}</td></tr>`;
    })
    .join("");
  const above = model.rubber.above;
  const banked = model.rubber.banked;
  const text = copy(model.lang);
  const cell = (n: number) => (n ? String(n) : "·");
  return `<section class="pad">
    <header><span>${esc(sidesIn(text.we))}</span><span>${esc(sidesIn(text.they))}</span></header>
    <p class="pad-label">${esc(text.above)}</p>
    <p class="pad-row"><span>${cell(above.NS)}</span><span>${cell(above.EW)}</span></p>
    <div class="pad-rule"></div>
    <p class="pad-label">${esc(text.gamesWon)}</p>
    <p class="pad-row games"><span>${dots(model.rubber.nsGames)}</span><span>${dots(model.rubber.ewGames)}</span></p>
    <p class="pad-row banked"><span>${cell(banked.NS)}</span><span>${cell(banked.EW)}</span></p>
    <div class="pad-rule"></div>
    <p class="below-label">${esc(text.thisGame)} <small>${esc(text.gameNeed)}</small></p>
    <div class="meters"><div class="meter">${meter("NS")}</div><div class="meter">${meter("EW")}</div></div>
    <p class="parts"><span>${below.NS}</span><span>${below.EW}</span></p>
    <div class="totals"><strong>${total.NS}</strong><strong>${total.EW}</strong></div>
    <div class="log-wrap"><table class="log"><tbody>${rows || `<tr><td colspan="4" class="quiet">${esc(text.noDeals)}</td></tr>`}</tbody></table></div>
  </section>`;
}

function prompt(model: Model): string {
  const text = copy(model.lang);
  const name = (seat: Seat) => seatName(model.lang, seat);
  if (model.phase === "shuffle") return text.shuffle;
  if (model.phase === "bid" && model.auction) {
    if (turnOf(model.auction) === "S" && !model.auction.finished && !watching(model)) return `${text.yourCall}. ${text.bidHelp}`;
    return fill(text.considering, { seat: name(turnOf(model.auction)) });
  }
  if (model.selected && playableSeat(model)) return text.clickAgain;
  if (model.phase === "resolve" && model.play) {
    const winner = model.play.tricks[model.play.tricks.length - 1]?.winner;
    return winner ? fill(text.winsTrick, { seat: name(winner) }) : "";
  }
  if (model.phase === "play" && model.play) {
    if (model.play.dummy === "S") return text.youAreDummy;
    const seat = model.play.turn;
    if (!humanMayPlay(model, seat)) return fill(text.toPlay, { seat: name(seat) });
    if (seat === model.play.dummy) return text.playDummy;
    if (model.play.tricks.length === 0 && model.play.currentTrick.length === 0) return text.openingLead;
    return text.yourCard;
  }
  return "";
}

function reviewBar(model: Model): string {
  const reviewed = reviewedTrick(model);
  const play = model.play;
  if (!reviewed || !play) return "";
  const text = copy(model.lang);
  const trick = play.tricks[reviewed.index];
  if (!trick) return "";
  const leader = trick.cards[0]?.seat;
  const meta = leader
    ? fill(text.trickMeta, { leader: seatName(model.lang, leader), winner: seatName(model.lang, trick.winner) })
    : "";
  return `<div class="review-bar">
    <button type="button" data-action="trick-prev" ${reviewed.index === 0 ? "disabled" : ""}>${esc(text.prevTrick)}</button>
    <p>${esc(fill(text.trickProgress, { n: reviewed.index + 1, total: reviewed.total }))}<span>${esc(meta)}</span></p>
    <button type="button" data-action="trick-next" ${reviewed.index >= reviewed.total - 1 ? "disabled" : ""}>${esc(text.nextTrick)}</button>
  </div>`;
}

function southRail(model: Model): string {
  const text = copy(model.lang);
  const actor = playableSeat(model);
  const bidding = !watching(model) && model.phase === "bid" && !!model.auction && turnOf(model.auction) === "S" && !model.auction.finished;
  const yourTurn = actor === "S" || bidding;
  const cards = southFan(model);
  const playButton = model.selected && actor
    ? `<button type="button" class="primary play-selected" data-action="play-selected">${esc(text.playSelected)}</button>`
    : "";
  const vul = model.vulAtDeal?.NS ?? false;
  const dealer = model.auction?.dealer === "S";
  return `<div class="rail ${yourTurn ? "your-turn" : ""} ${actor && actor !== "S" ? "dummy-turn" : ""}">
    <div class="plaque south-plaque ${vul ? "vul" : ""}">
      <span>${esc(seatName(model.lang, "S"))}</span><small>${esc(text.you)}</small>
      ${dealer ? `<i class="chip">D</i>` : ""}
      ${vul ? `<b>${esc(text.vul)}</b>` : ""}
    </div>
    <p class="prompt" aria-live="polite">${esc(prompt(model))}</p>
    ${coachBar(model, yourTurn || actor !== null)}
    ${coachPanel(model, "rail")}
    ${compactBids(model)}
    ${playButton}
    ${cards}
  </div>`;
}

function diagram(model: Model): string {
  if (!model.hands) return "";
  const block = (seat: Seat) => `<div class="hand ${seat.toLowerCase()}"><h3>${esc(seatName(model.lang, seat))}</h3>${handDiagram(model.hands![seat]).map((line) => `<p>${esc(line)}</p>`).join("")}</div>`;
  return `<div class="diagram">${block("N")}<div class="diagram-mid">${block("W")}<div class="diagram-result"></div>${block("E")}</div>${block("S")}</div>`;
}

function honorLine(model: Model): string {
  const reason = model.score?.honors?.reason;
  if (!reason || !model.score?.honors) return "";
  const text = copy(model.lang);
  const label = reason.startsWith("four aces")
    ? text.fourAces
    : reason.startsWith("five trump")
      ? text.fiveHonors
      : reason.startsWith("four trump")
        ? text.fourHonors
        : reason;
  return `<p class="honors">${esc(label)} · ${sideLabel(model.score.honors.side)} +${model.score.honors.points}</p>`;
}

function resultTitle(model: Model): string {
  const text = copy(model.lang);
  const score = model.score;
  if (!score?.contract) return text.passedOut;
  const name = fill(text.contractLine, {
    contract: formatContract(score.contract),
    seat: letter(score.contract.declarer),
  });
  const need = score.contract.level + 6;
  if (score.made) {
    const extra = score.tricksWonByDeclarer - need;
    return extra > 0
      ? fill(text.madeExtra, { name, tricks: score.tricksWonByDeclarer, extra })
      : fill(text.made, { name, tricks: score.tricksWonByDeclarer });
  }
  return fill(text.down, { name, n: need - score.tricksWonByDeclarer });
}

function resultOverlay(model: Model): string {
  if (model.practice) return practiceResultOverlay(model, resultTitle(model));
  if (model.online?.view?.practice) return onlinePracticeResultOverlay(model, resultTitle(model));
  if (!model.sheetOpen || (model.phase !== "result" && model.phase !== "done") || !model.rubber) return "";
  if (model.phase === "result" && !model.score) return "";
  const text = copy(model.lang);
  const total = totals(model.rubber);
  const last = model.history[model.history.length - 1];
  const delta = last ? fill(text.delta, { ns: signed(last.ns), ew: signed(last.ew) }) : "";
  const rubberNote = model.phase === "done"
    ? `<p class="rubber-note">${esc(rubberSummary(model))}</p><button type="button" class="primary" data-action="new">${esc(text.newRubber)}</button>`
    : `<button type="button" class="primary" data-action="next">${esc(text.nextDeal)}</button>`;
  return `<div class="overlay"><div class="sheet result-sheet">
    <p class="eyebrow">${model.phase === "done" ? esc(text.rubberWord) : esc(fill(text.dealLabel, { n: model.history.length }))}</p>
    <h2>${esc(resultTitle(model))}</h2>
    <p class="delta">${esc(delta)}</p>
    ${honorLine(model)}
    <p class="running">${esc(fill(text.rubberTotal, { ns: total.NS, ew: total.EW }))}</p>
    ${diagram(model)}
    <div class="sheet-actions">${rubberNote}${model.online ? `<button type="button" data-action="online-seats-open">${esc(text.changeSeat)}</button>` : ""}${model.score ? `<button type="button" data-action="download">${esc(text.downloadDeal)}</button>` : ""}${model.score && (model.online ? (model.online.view?.deals ?? 0) > 0 : model.archive.length) ? `<button type="button" data-action="replay-latest">${esc(text.replayThis)}</button>` : ""}<button type="button" data-action="close-result">${esc(text.lookAtTable)}</button></div>
  </div></div>`;
}

function signed(n: number): string {
  if (!n) return "0";
  return n > 0 ? `+${n}` : `${n}`;
}

function rubberSummary(model: Model): string {
  const text = copy(model.lang);
  const rubber = model.rubber!;
  const gameSide = sidesIn(rubber.nsGames >= 2 ? text.sideNS : rubber.ewGames >= 2 ? text.sideEW : text.sideNeither);
  if (rubber.abandoned) return text.stoppedEarly;
  const winner = rubber.winner === "NS" ? text.youWinRubber : rubber.winner === "EW" ? sidesIn(text.theyWinRubber) : text.rubberTie;
  const bonusSide = rubber.nsGames >= 2 ? "NS" : "EW";
  const bonus = (bonusSide === "NS" ? rubber.ewGames : rubber.nsGames) === 0 ? 700 : 500;
  return fill(text.rubberBonus, { side: gameSide, bonus, winner });
}

function intro(model: Model): string {
  const text = copy(model.lang);
  return `<div class="intro">
    <div class="intro-lamp"></div>
    <div class="intro-card">
      <button type="button" class="lang-switch" data-action="lang">${esc(text.langSwitch)}</button>
      <p class="eyebrow">${esc(text.introEyebrow)}</p>
      <h1>Baize</h1>
      <p class="lede">${esc(text.lede)}</p>
      <label>${esc(text.seed)} <input id="seed" inputmode="numeric" value="${model.seed}" aria-label="${esc(text.seed)}" /></label>
      <div class="intro-actions">
        ${model.resume ? `<button type="button" class="primary" data-action="resume">${esc(text.resumeRubber)}</button>` : ""}
        <button type="button"${model.resume ? "" : ` class="primary"`} data-action="start">${esc(model.resume ? text.newRubber : text.start)}</button>
        <button type="button" data-action="friends-open">${esc(text.friends)}</button>
        ${model.lastTable ? `<button type="button" data-action="back-to-table">${esc(fill(text.backToOnlineTable, { id: model.lastTable.table }))}</button>` : ""}
        <button type="button" data-action="open-tutorial">${esc(text.tutorial)}</button>
        <button type="button" data-action="open-play-lesson">${esc(text.playLesson)}</button>
        <button type="button" data-action="open-playbook">${esc(text.playbook)}</button>
        <button type="button" data-action="open-rules">${esc(text.laws)}</button>
        <button type="button" data-action="open-convention">${esc(text.agreement)}</button>
        <button type="button" data-action="open-archive">${esc(text.pastDeals)}</button>
        <button type="button" data-action="open-coach">${esc(text.coach)}</button>
        <button type="button" data-action="lang">${esc(text.langSwitch)}</button>
      </div>
    </div>
  </div>`;
}

export function renderApp(model: Model): string {
  const text = copy(model.lang);
  const online = model.online ?? null;
  turned = online?.view ? turnFor(online.view.you) : null;
  const overlays = model.friends
    ? friendsOverlay(model)
    : online?.view?.request && online.view.phase !== "lobby"
    ? requestOverlay(model)
    : model.coachSettings
    ? coachOverlay(model)
    : model.archiveOpen
    ? archiveOverlay(model, model.phase === "shuffle" || model.phase === "resolve", !!model.confirmClear)
    : model.tutorial
    ? tutorialOverlay(model)
    : model.playbook
      ? playbookOverlay(model)
      : model.rules
        ? rulesOverlay(model.lang)
        : model.convention
          ? agreementOverlay(model.lang)
          : model.online?.seatsOpen
            ? seatsOverlay(model)
            : resultOverlay(model);
  if (online && (!online.view || online.view.phase === "lobby" || !model.rubber || !model.hands || !model.auction)) {
    return `${lobbyPage(model)}${overlays}`;
  }
  if (model.phase === "intro" || !model.rubber || !model.hands || !model.auction) {
    return `${intro(model)}${overlays}`;
  }
  const total = totals(model.rubber);
  const tablePractice = online?.view?.practice ?? null;
  const practising = !!model.practice || !!tablePractice;
  // Past deals open between deals, and during a real deal; not while the table practises one, whose original shows every hand.
  const dealsOpen = online ? !tablePractice || model.phase === "result" : true;
  const brandLine = online
    ? [
        fill(text.tableLine, { id: online.link.table }),
        tablePractice ? `${text.practiceBadge} · ${onlineDealName(model.lang, tablePractice.rubber, tablePractice.dealNumber)}` : "",
        onlineHeaderNote(model),
      ]
        .filter(Boolean)
        .join(" · ")
    : model.practice
    ? `${text.practiceBadge} · ${fill(text.pastDealLine, { n: model.practice.record.dealNumber, seed: model.practice.record.seed })}`
    : fill(text.seedLine, { seed: model.seed });
  return `<div class="shell${practising ? " practising" : ""}">
    <header class="top">
      <div class="brand"><span>Baize</span><small>${esc(brandLine)}</small></div>
      <div class="live-score"><span>${esc(sidesIn(text.we))} ${total.NS}</span><span>${esc(sidesIn(text.they))} ${total.EW}</span></div>
      <div class="top-actions">
        <button type="button" class="home-button" data-action="${online ? "online-solo" : "home"}" title="${esc(text.homeTitle)}">${esc(text.home)}</button>
        <button type="button" class="lang-switch" data-action="lang">${esc(text.langSwitch)}</button>
        <button type="button" data-action="sound">${model.muted ? esc(text.soundOff) : esc(text.soundOn)}</button>
        ${model.practice ? `<button type="button" class="primary" data-action="practice-leave">${esc(text.practiceLeave)}</button>` : ""}
        ${tablePractice && online?.view?.you ? `<button type="button" class="primary" data-action="online-practice-stop">${esc(model.phase === "result" ? text.practiceLeave : text.practiceStop)}</button>` : ""}
        ${model.phase === "result" && !practising ? `<button type="button" data-action="next">${esc(text.nextDeal)}</button>` : ""}
        ${(model.phase === "result" || model.phase === "done") && !model.sheetOpen ? `<button type="button" data-action="show-result">${esc(text.showResult)}</button>` : ""}
        ${(model.phase === "result" || model.phase === "done") && model.score && !practising ? `<button type="button" data-action="download">${esc(text.downloadDeal)}</button>` : ""}
        ${online ? `<button type="button" data-action="online-seats-open">${esc(text.seatsButton)}</button>` : ""}
        ${online ? `<button type="button" data-action="online-copy" title="${esc(tableShareUrl(model))}">${esc(online.copied ? text.copied : text.invite)}</button>` : ""}
        ${dealsOpen ? `<button type="button" data-action="open-archive">${esc(text.pastDeals)}</button>` : ""}
        <button type="button" data-action="open-tutorial">${esc(text.tutorial)}</button>
        <button type="button" data-action="open-play-lesson">${esc(text.playLesson)}</button>
        <button type="button" data-action="open-playbook">${esc(text.playbook)}</button>
        <button type="button" data-action="open-convention">${esc(text.agreement)}</button>
        <button type="button" data-action="open-rules">${esc(text.laws)}</button>
        <button type="button" data-action="open-coach">${esc(text.coach)}</button>
        ${model.phase === "done" && !practising ? `<button type="button" data-action="new">${esc(text.newRubber)}</button>` : ""}
        ${model.rubber && !model.rubber.rubberOver && !practising ? `<button type="button" data-action="end">${esc(model.confirmEnd ? text.leaveNow : text.leave)}</button>` : ""}
      </div>
    </header>
    <div class="layout">
      <section class="stage">
        <div class="felt-wrap">
          ${seatBlock(model, "N", "north")}
          ${seatBlock(model, "W", "west")}
          <div class="table">${center(model)}</div>
          ${whyNote(model)}
          ${seatBlock(model, "E", "east")}
        </div>
        ${reviewBar(model)}
        ${southRail(model)}
      </section>
      <aside class="dock">
        ${coachPanel(model, "dock")}
        <h2>${esc(text.auction)}</h2>
        ${auctionRows(model)}
        ${biddingBox(model)}
        <h2>${esc(text.score)}</h2>
        ${scorePad(model)}
      </aside>
    </div>
  </div>${overlays}`;
}
