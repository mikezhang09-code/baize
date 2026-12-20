import { describeCall } from "../engine/auction";
import { formatCard, handDiagram } from "../engine/cards";
import type { Card, Seat, Side } from "../engine/types";
import { canPlayFrom, parseCall, positionAt, stepCount, type DealRecord } from "./archive";
import { copy, fill, type Lang } from "./i18n";
import type { Model } from "./model";
import { practiceCanStart } from "../online/protocol";
import { whyText } from "./why";

function esc(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
}

function seatName(lang: Lang, seat: Seat): string {
  const text = copy(lang);
  return { N: text.north, E: text.east, S: text.south, W: text.west }[seat];
}

function signed(n: number): string {
  if (!n) return "0";
  return n > 0 ? `+${n}` : `${n}`;
}

function vulName(lang: Lang, vul: Record<Side, boolean>): string {
  const text = copy(lang);
  if (vul.NS && vul.EW) return text.vulBoth;
  if (vul.NS) return text.vulNS;
  if (vul.EW) return text.vulEW;
  return text.vulNone;
}

function dateOf(record: DealRecord, lang: Lang): string {
  const when = new Date(record.savedAt);
  if (Number.isNaN(when.getTime())) return "";
  return when.toLocaleString(lang === "zh" ? "zh-CN" : "en-GB", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

/** A past deal's name: its seed in the solo game, its rubber at an online table. */
function dealTitle(lang: Lang, record: DealRecord): string {
  const text = copy(lang);
  return record.rubber ? fill(text.onlineDealLine, { r: record.rubber, n: record.dealNumber }) : fill(text.pastDealLine, { n: record.dealNumber, seed: record.seed });
}

/** The past-deals sheet: the list, or one deal being stepped through. */
export function archiveOverlay(model: Model, tableBusy: boolean, confirmClear: boolean): string {
  if (model.replay) {
    const record = model.archive.find((entry) => entry.id === model.replay!.id);
    if (record) return replaySheet(model, record, model.replay.step, tableBusy);
  }
  const text = copy(model.lang);
  // At an online table the list is the table's own deals, kept by the server: they can be replayed and downloaded, not removed.
  const online = !!model.online;
  const note = model.archiveNote ? `<p class="key-status error" role="status">${esc(model.archiveNote)}</p>` : "";
  const rows = model.archive.length
    ? `<ul class="past-deals">${model.archive
        .map(
          (record) => `<li>
        <div class="past-deal-text">
          <b>${esc(dealTitle(model.lang, record))}</b>
          <span>${esc(record.result)}</span>
          <small>${esc(online ? fill(text.onlineDealDelta, { ns: signed(record.delta.NS), ew: signed(record.delta.EW) }) : fill(text.pastDealDelta, { date: dateOf(record, model.lang), ns: signed(record.delta.NS), ew: signed(record.delta.EW) }))}</small>
        </div>
        <div class="past-deal-actions">
          <button type="button" class="primary" data-action="replay-open" data-id="${esc(record.id)}">${esc(text.replay)}</button>
          <button type="button" data-action="archive-json" data-id="${esc(record.id)}">${esc(text.downloadJson)}</button>
          ${online ? "" : `<button type="button" data-action="archive-delete" data-id="${esc(record.id)}">${esc(text.deleteDeal)}</button>`}
        </div>
      </li>`,
        )
        .join("")}</ul>`
    : `<p>${esc(online ? text.onlineNoDeals : text.noPastDeals)}</p>`;
  return `<div class="overlay"><article class="sheet archive-sheet">
    <p class="eyebrow">${esc(online ? text.onlineDealsEyebrow : text.pastDealsEyebrow)}</p>
    <h2>${esc(text.pastDeals)}</h2>
    ${rows}
    ${note}
    <div class="sheet-actions">
      ${online ? "" : `<label class="file-button">${esc(text.openJson)}<input id="archive-file" type="file" accept="application/json,.json" /></label>`}
      ${model.archive.length && !online ? `<button type="button" data-action="archive-clear">${esc(confirmClear ? text.clearAllConfirm : text.clearAll)}</button>` : ""}
      <button type="button" data-action="close-archive">${esc(model.phase === "intro" ? text.close : text.backToTable)}</button>
    </div>
  </article></div>`;
}

function stepLabel(lang: Lang, record: DealRecord, step: number): string {
  const text = copy(lang);
  if (step === 0) return text.stepStart;
  if (step <= record.calls.length) {
    const before = positionAt(record, step - 1).auction;
    const seat = before.calls.length === 0 ? record.dealer : nextSeat(before.calls[before.calls.length - 1]!.seat);
    return fill(text.stepCall, { n: step, total: record.calls.length, seat: seatName(lang, seat), call: describeCall(parseCall(record.calls[step - 1]!)) });
  }
  const index = step - record.calls.length - 1;
  const before = positionAt(record, step - 1).play;
  const seat = before?.turn ?? "S";
  const card = positionAt(record, step).play;
  const played = card ? lastCard(card) : null;
  return fill(text.stepCard, {
    trick: Math.floor(index / 4) + 1,
    n: (index % 4) + 1,
    seat: seatName(lang, seat),
    card: played ? formatCard(played) : record.cards[index] ?? "",
  });
}

function nextSeat(seat: Seat): Seat {
  return ({ N: "E", E: "S", S: "W", W: "N" } as const)[seat];
}

function lastCard(play: NonNullable<ReturnType<typeof positionAt>["play"]>): Card | null {
  if (play.currentTrick.length) return play.currentTrick[play.currentTrick.length - 1]!.card;
  const trick = play.tricks[play.tricks.length - 1];
  return trick ? trick.cards[trick.cards.length - 1]!.card : null;
}

function replaySheet(model: Model, record: DealRecord, step: number, tableBusy: boolean): string {
  const text = copy(model.lang);
  const total = stepCount(record);
  const position = positionAt(record, step);
  const hands = position.play ? position.play.hands : position.hands;
  const block = (seat: Seat) =>
    `<div class="hand ${seat.toLowerCase()}"><h3>${esc(seatName(model.lang, seat))}</h3>${handDiagram(hands[seat]).map((line) => `<p>${esc(line)}</p>`).join("")}</div>`;
  const order: Seat[] = ["W", "N", "E", "S"];
  const cells: string[] = [];
  for (let i = 0; i < order.indexOf(record.dealer); i++) cells.push("");
  for (const entry of position.auction.calls) cells.push(describeCall(entry.call));
  const rows: string[] = [];
  for (let i = 0; i < cells.length; i += 4) {
    const row = cells.slice(i, i + 4);
    while (row.length < 4) row.push("");
    rows.push(`<tr>${row.map((cell) => `<td>${esc(cell)}</td>`).join("")}</tr>`);
  }
  const auction = `<table class="replay-auction"><thead><tr>${order.map((seat) => `<th>${esc(seatName(model.lang, seat))}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table>`;
  let trickHtml = "";
  const play = position.play;
  if (play && (play.currentTrick.length || play.tricks.length)) {
    const showing = play.currentTrick.length ? play.currentTrick : play.tricks[play.tricks.length - 1]!.cards;
    const heading = play.currentTrick.length
      ? text.replayTrick
      : fill(text.replayLastTrick, { seat: seatName(model.lang, play.tricks[play.tricks.length - 1]!.winner) });
    const ns = play.tricksWon.N + play.tricksWon.S;
    const ew = play.tricksWon.E + play.tricksWon.W;
    trickHtml = `<p class="replay-trick"><b>${esc(heading)}:</b> ${showing.map(({ seat, card }) => `${esc(seatName(model.lang, seat))} ${esc(formatCard(card))}`).join(" · ")}</p>
      <p class="replay-count">${esc(fill(text.replayTricks, { ns, ew }))}</p>`;
  }
  // The robot's reason for the call or card just stepped to, when the deal kept one.
  const why = step === 0 ? null : step <= record.calls.length ? record.whys?.calls[step - 1] : record.whys?.cards[step - record.calls.length - 1];
  const whyHtml = why ? `<p class="replay-why"><b>${esc(text.whyLabel)}:</b> ${esc(whyText(model.lang, why))}</p>` : "";
  const playable = canPlayFrom(record, step);
  let blocked = playable && tableBusy && !model.practice;
  let label = text.playFromHere;
  let helpText = blocked ? text.playFromHereWait : text.playFromHereHelp;
  const view = model.online?.view;
  if (model.online) {
    // At an online table the whole table plays on from here, once the deal in hand is over.
    label = text.tablePlayFromHere;
    const seated = !!view && view.you !== null;
    const between = !!view && practiceCanStart(view.phase);
    blocked = !seated || !between;
    helpText = !seated ? text.tablePlayWatch : !between ? text.tablePlayWait : text.tablePlayHelp;
  }
  const button = playable
    ? `<button type="button" class="primary" data-action="play-from-here" ${blocked ? "disabled" : ""}>${esc(label)}</button>`
    : "";
  const help = playable ? `<p class="field-help">${esc(helpText)}</p>` : "";
  const note = model.archiveNote ? `<p class="key-status error" role="status">${esc(model.archiveNote)}</p>` : "";
  return `<div class="overlay"><article class="sheet archive-sheet replay-sheet">
    <p class="eyebrow">${esc(dealTitle(model.lang, record))}</p>
    <h2>${esc(record.result)}</h2>
    <p>${esc(fill(text.dealerVul, { dealer: seatName(model.lang, record.dealer), vul: vulName(model.lang, record.vulnerable) }))}</p>
    <div class="replay-controls">
      <button type="button" data-action="replay-step" data-to="first" ${step === 0 ? "disabled" : ""}>${esc(text.stepFirst)}</button>
      <button type="button" data-action="replay-step" data-to="prev" ${step === 0 ? "disabled" : ""}>${esc(text.stepPrev)}</button>
      <p><b>${esc(stepLabel(model.lang, record, step))}</b><span>${esc(fill(text.stepOf, { n: step, total }))}</span></p>
      <button type="button" data-action="replay-step" data-to="next" ${step >= total ? "disabled" : ""}>${esc(text.stepNext)}</button>
      <button type="button" data-action="replay-step" data-to="last" ${step >= total ? "disabled" : ""}>${esc(text.stepLast)}</button>
    </div>
    <div class="diagram">${block("N")}<div class="diagram-mid">${block("W")}<div class="diagram-result">${auction}</div>${block("E")}</div>${block("S")}</div>
    ${trickHtml}
    ${whyHtml}
    ${help}
    ${note}
    <div class="sheet-actions">
      ${button}
      <button type="button" data-action="archive-json" data-id="${esc(record.id)}">${esc(text.downloadJson)}</button>
      <button type="button" data-action="replay-back">${esc(text.backToList)}</button>
      <button type="button" data-action="close-archive">${esc(model.phase === "intro" ? text.close : text.backToTable)}</button>
    </div>
  </article></div>`;
}

/** The result sheet after a practice attempt: this time against the original. */
export function practiceResultOverlay(model: Model, resultText: string): string {
  const practice = model.practice;
  if (!practice || !model.sheetOpen || model.phase !== "result") return "";
  const text = copy(model.lang);
  return `<div class="overlay"><div class="sheet result-sheet">
    <p class="eyebrow">${esc(text.practiceTitle)}</p>
    <h2>${esc(fill(text.practiceNow, { result: resultText }))}</h2>
    <p class="delta">${esc(fill(text.practiceOriginal, { result: practice.record.result }))}</p>
    <div class="sheet-actions">
      <button type="button" class="primary" data-action="practice-again">${esc(text.practiceAgain)}</button>
      <button type="button" data-action="replay-practice">${esc(text.replayOriginal)}</button>
      <button type="button" data-action="close-result">${esc(text.lookAtTable)}</button>
      <button type="button" data-action="practice-leave">${esc(text.practiceLeave)}</button>
    </div>
  </div></div>`;
}
