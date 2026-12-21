import type { Seat } from "../engine/types";
import { KNOWN_SERVERS } from "../online/config";
import { SEATS } from "../engine/types";
import { shareUrl } from "../online/client";
import { seatsCanMove, type SeatInfo, type TableView } from "../online/protocol";
import { turnFor } from "../online/rotate";
import { copy, fill, type Lang } from "./i18n";
import type { Model } from "./model";

function esc(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
}

function compassName(lang: Lang, seat: Seat): string {
  const text = copy(lang);
  return { N: text.north, E: text.east, S: text.south, W: text.west }[seat];
}

/** The page's own address with the table in it, to send to friends. */
export function tableShareUrl(model: Model): string {
  if (!model.online) return "";
  const href = typeof location !== "undefined" ? location.href : "https://example.invalid/";
  return shareUrl(href, model.online.link);
}

/** Who sits in a seat drawn on screen, as the plaque shows it. */
export function occupantLabel(model: Model, screenSeat: Seat): string | null {
  const view = model.online?.view;
  if (!view) return null;
  const text = copy(model.lang);
  const real = turnFor(view.you).toTable[screenSeat];
  if (real === view.you) return text.you;
  const info = view.seats.find((entry) => entry.seat === real);
  if (!info || !info.name) return text.robot;
  if (info.covered) return fill(text.robotFor, { name: info.name });
  if (info.away) return fill(text.away, { name: info.name });
  return info.name;
}

function statusLine(model: Model): string {
  const online = model.online!;
  const text = copy(model.lang);
  if (online.busy && online.pause) return `<p class="online-status">${esc(online.pause === "resting" ? text.resting : text.waking)}</p>`;
  if (online.error) return `<p class="online-error">${esc(online.error)}</p>`;
  if (online.status === "waking") return `<p class="online-status">${esc(text.waking)}</p>`;
  if (online.status === "resting") return `<p class="online-status">${esc(text.resting)}</p>`;
  if (online.status === "connecting" && online.token) return `<p class="online-status">${esc(text.connecting)}</p>`;
  if (online.status === "polling") return `<p class="online-status">${esc(text.polling)}</p>`;
  if (online.status === "lost") return `<p class="online-error">${esc(text.lost)}</p>`;
  if (online.status === "asleep") return `<p class="online-status">${esc(text.asleep)}</p><div class="intro-actions"><button type="button" class="primary" data-action="online-resume">${esc(text.resume)}</button></div>`;
  return "";
}

/** A short line for the table's header while a deal is on. */
export function onlineHeaderNote(model: Model): string {
  const online = model.online;
  if (!online) return "";
  const text = copy(model.lang);
  if (online.status === "lost") return text.lost;
  if (online.status === "asleep") return text.asleep;
  if (online.status === "waking") return text.waking;
  if (online.status === "resting") return text.resting;
  if (online.status === "polling") return text.polling;
  if (online.status === "connecting") return text.connecting;
  if (online.view?.notice) return online.view.notice;
  if (online.view?.pending) return fill(text.movingTo, { seat: compassName(model.lang, online.view.pending) });
  if (online.view && online.view.you === null) return online.view.seats.some((info) => !info.name) ? text.watchingFree : text.watching;
  return "";
}

function partnerOf(seat: Seat): Seat {
  return ({ N: "S", S: "N", E: "W", W: "E" } as const)[seat];
}

function seatButton(action: string, seat: Seat, label: string, extra = "", primary = false): string {
  return `<button type="button"${primary ? ' class="primary"' : ""} data-action="${action}" data-seat="${seat}"${extra}>${esc(label)}</button>`;
}

/** One seat at the table: who has it and what this player can do about it. */
function seatRow(model: Model, info: SeatInfo): string {
  const text = copy(model.lang);
  const online = model.online!;
  const view = online.view!;
  const you = view.you;
  const mine = info.seat === you;
  const movable = seatsCanMove(view.phase);
  const pending = view.pending ?? null;
  let who = info.name ? (mine ? `${info.name} · ${text.you}` : info.away ? fill(text.away, { name: info.name }) : info.name) : text.robot;
  if (info.next && pending !== info.seat) who += ` · ${fill(text.nextHere, { name: info.next })}`;
  const partner = you && !mine && partnerOf(you) === info.seat ? `<em class="seat-tag">${esc(text.partnerTag)}</em>` : "";
  let action = "";
  if (online.token) {
    if (mine) {
      if (pending) action = seatButton("online-sit", info.seat, text.stayHere);
    } else if (!info.name) {
      if (movable) action = seatButton("online-sit", info.seat, text.sitHere);
      else if (pending === info.seat) action = `<button type="button" class="picked" disabled>${esc(text.picked)}</button>`;
      else if (!info.next) action = seatButton("online-sit", info.seat, text.sitNextDeal);
    } else if (you && movable) {
      const asked = (view.offers ?? []).some((offer) => offer.from === you && offer.to === info.seat);
      action = asked
        ? seatButton("online-swap-answer", info.seat, text.takeBack, ' data-accept="0"')
        : seatButton("online-swap", info.seat, text.askSwap);
    }
  }
  const classes = ["lobby-seat", mine ? "mine" : "", info.name ? "" : "robot", pending === info.seat ? "picked" : ""].filter(Boolean).join(" ");
  return `<li class="${classes}"><b>${esc(compassName(model.lang, info.seat))}</b><span>${esc(who)}${partner}</span>${action}</li>`;
}

/** Requests to change seats that involve this player, with their answers. */
function offerLines(model: Model): string {
  const text = copy(model.lang);
  const view = model.online!.view!;
  const you = view.you;
  if (!you) return "";
  const nameAt = (seat: Seat) => view.seats.find((info) => info.seat === seat)?.name ?? text.robot;
  return (view.offers ?? [])
    .map((offer) => {
      if (offer.to === you) {
        return `<div class="seat-offer"><p>${esc(fill(text.swapAsk, { name: nameAt(offer.from), seat: compassName(model.lang, offer.from) }))}</p>
          <div class="seat-offer-actions">${seatButton("online-swap-answer", offer.from, text.acceptSwap, ' data-accept="1"', true)}${seatButton("online-swap-answer", offer.from, text.declineSwap, ' data-accept="0"')}</div></div>`;
      }
      if (offer.from === you) {
        return `<div class="seat-offer"><p>${esc(fill(text.swapWaiting, { name: nameAt(offer.to) }))}</p></div>`;
      }
      return "";
    })
    .join("");
}

/** The four seats, the requests to change seats, and a line on when moves happen. */
function seatChooser(model: Model): string {
  const text = copy(model.lang);
  const view = model.online!.view!;
  const help = seatsCanMove(view.phase) ? text.seatsHelpBetween : text.seatsHelpDeal;
  const moving = view.pending ? `<p class="online-status">${esc(fill(text.movingTo, { seat: compassName(model.lang, view.pending) }))}</p>` : "";
  return `${offerLines(model)}
    <ul class="lobby-seats">${SEATS.map((seat) => seatRow(model, view.seats.find((info) => info.seat === seat)!)).join("")}</ul>
    <p class="field-help">${esc(help)}</p>${moving}`;
}

/** True when someone has asked this player to change seats and is waiting for an answer. */
export function swapAskedOfMe(view: TableView | null | undefined): boolean {
  return !!view && view.you !== null && (view.offers ?? []).some((offer) => offer.to === view.you);
}

/** At the table: the seats sheet, to move, swap, or give a seat back to a robot. */
export function seatsOverlay(model: Model): string {
  const online = model.online;
  const view = online?.view;
  if (!online?.seatsOpen || !view || view.phase === "lobby") return "";
  const text = copy(model.lang);
  return `<div class="overlay"><article class="sheet coach-sheet seats-sheet">
    <p class="eyebrow">${esc(fill(text.tableLine, { id: view.id }))}</p>
    <h2>${esc(text.seatsTitle)}</h2>
    ${seatChooser(model)}
    ${online.error ? `<p class="online-error">${esc(online.error)}</p>` : ""}
    <div class="sheet-actions">
      <button type="button" class="primary" data-action="online-seats-close">${esc(text.closeSeats)}</button>
      ${view.you ? `<button type="button" data-action="online-leave">${esc(text.leaveSeat)}</button>` : ""}
    </div>
  </article></div>`;
}

/** Before joining: the four seats as the server last told them, to pick a free one. */
function joinPicker(model: Model): string {
  const online = model.online!;
  const peek = online.peek;
  if (!peek) return "";
  const text = copy(model.lang);
  const rows = SEATS.map((seat) => {
    const info = peek.seats.find((entry) => entry.seat === seat)!;
    const free = !info.name && !info.next;
    const picked = free && online.pick === seat;
    const who = info.name ?? (info.next ? fill(text.nextHere, { name: info.next }) : text.robot);
    const action = free
      ? picked
        ? `<button type="button" class="picked" data-action="online-pick" data-seat="${seat}" aria-pressed="true">${esc(text.picked)}</button>`
        : seatButton("online-pick", seat, text.pickSeat)
      : "";
    return `<li class="lobby-seat${info.name ? "" : " robot"}${picked ? " picked" : ""}"><b>${esc(compassName(model.lang, seat))}</b><span>${esc(who)}</span>${action}</li>`;
  }).join("");
  const anyFree = peek.seats.some((info) => !info.name && !info.next);
  const note = !anyFree ? text.joinFull : !seatsCanMove(peek.phase) ? text.joinMidDeal : "";
  return `<ul class="lobby-seats">${rows}</ul>${note ? `<p class="field-help">${esc(note)}</p>` : ""}`;
}

/** The join button's words: the seat picked, or watching when no seat is free. */
function joinLabel(model: Model): string {
  const online = model.online!;
  const text = copy(model.lang);
  const peek = online.peek;
  if (!peek) return text.joinTable;
  if (!peek.seats.some((info) => !info.name && !info.next)) return text.joinWatch;
  return online.pick ? fill(text.joinAs, { seat: compassName(model.lang, online.pick) }) : text.joinTable;
}

/** Before the first deal: the link to send, the four seats, and the button that deals. */
export function lobbyPage(model: Model): string {
  const online = model.online!;
  const text = copy(model.lang);
  const view = online.view;
  if (online.token && !view && !online.error) {
    return `<div class="intro"><div class="intro-lamp"></div><div class="intro-card online-card">
      <p class="eyebrow">${esc(fill(text.tableLine, { id: online.link.table }))}</p>
      <h1>Baize</h1>
      <p class="online-status">${esc(online.pause === "resting" || online.status === "resting" ? text.resting : online.pause === "waking" || online.status === "waking" ? text.waking : online.status === "lost" ? text.lost : online.status === "asleep" ? text.asleep : text.connecting)}</p>
      <div class="intro-actions"><button type="button" data-action="online-solo">${esc(text.home)}</button></div>
    </div></div>`;
  }
  if (!online.token || !view) {
    return `<div class="intro"><div class="intro-lamp"></div><div class="intro-card online-card">
      <button type="button" class="lang-switch" data-action="lang">${esc(text.langSwitch)}</button>
      <p class="eyebrow">${esc(fill(text.tableLine, { id: online.link.table }))}</p>
      <h1>Baize</h1>
      <p class="lede">${esc(text.joinHelp)}</p>
      <label>${esc(text.nickname)} <input id="online-name" maxlength="20" autocomplete="nickname" value="${esc(online.name)}" /></label>
      ${joinPicker(model)}
      ${statusLine(model)}
      <div class="intro-actions">
        <button type="button" class="primary" data-action="online-join" ${online.busy ? "disabled" : ""}>${esc(joinLabel(model))}</button>
        <button type="button" data-action="online-solo">${esc(text.home)}</button>
      </div>
    </div></div>`;
  }
  const link = tableShareUrl(model);
  const seated = view.you !== null;
  return `<div class="intro"><div class="intro-lamp"></div><div class="intro-card online-card">
    <button type="button" class="lang-switch" data-action="lang">${esc(text.langSwitch)}</button>
    <p class="eyebrow">${esc(fill(text.tableLine, { id: view.id }))}</p>
    <h1>Baize</h1>
    <label>${esc(text.tableLink)} <input id="online-link" readonly value="${esc(link)}" /></label>
    <div class="intro-actions"><button type="button" data-action="online-copy">${esc(online.copied ? text.copied : text.copyLink)}</button></div>
    ${seatChooser(model)}
    <p class="lede">${esc(seated || view.seats.some((info) => !info.name) ? text.lobbyHelp : text.watching)}</p>
    ${statusLine(model)}
    <div class="intro-actions">
      ${seated ? `<button type="button" class="primary" data-action="online-start">${esc(text.startRubber)}</button>` : ""}
      <button type="button" data-action="online-solo">${esc(text.home)}</button>
    </div>
  </div></div>`;
}

/** On the first page: make a table on a game server. */
export function friendsOverlay(model: Model): string {
  const form = model.friends;
  if (!form) return "";
  const text = copy(model.lang);
  return `<div class="overlay"><article class="sheet coach-sheet friends-sheet">
    <p class="eyebrow">Baize</p>
    <h2>${esc(text.friends)}</h2>
    <p>${esc(text.friendsHelp)}</p>
    <label class="field">${esc(text.serverLabel)} <input id="friends-server" inputmode="url" placeholder="https://" value="${esc(form.server)}" /></label>
    <div class="server-picks">${KNOWN_SERVERS.map(
      (server) =>
        `<button type="button" data-action="friends-server" data-server="${esc(server.url)}" aria-pressed="${form.server === server.url}">${esc(server.id === "cloud" ? text.serverCloud : text.serverPrized)}</button>`,
    ).join("")}</div>
    <p class="field-help">${esc(text.serverHelp)}</p>
    <label class="field">${esc(text.nickname)} <input id="friends-name" maxlength="20" autocomplete="nickname" value="${esc(form.name)}" /></label>
    ${form.busy && form.pause ? `<p class="online-status">${esc(form.pause === "resting" ? text.resting : text.waking)}</p>` : form.error ? `<p class="online-error">${esc(form.error)}</p>` : ""}
    <div class="sheet-actions">
      <button type="button" class="primary" data-action="friends-create" ${form.busy ? "disabled" : ""}>${esc(text.createTable)}</button>
      <button type="button" data-action="friends-close">${esc(text.backToSolo)}</button>
    </div>
  </article></div>`;
}

/** Where a practice deal starts, in words: the start, a call, or a card of a trick. */
export function practiceFrom(lang: Lang, step: number, calls: number): string {
  const text = copy(lang);
  if (step <= 0) return text.practiceFromStart;
  if (step < calls) return fill(text.practiceFromCall, { n: step + 1 });
  const index = step - calls;
  return fill(text.practiceFromCard, { trick: Math.floor(index / 4) + 1, n: (index % 4) + 1 });
}

/** A past deal at an online table, named by its rubber and deal. */
export function onlineDealName(lang: Lang, rubber: number, dealNumber: number): string {
  return fill(copy(lang).onlineDealLine, { r: rubber, n: dealNumber });
}

/** True when this player is asked to agree to the table's waiting request. */
export function requestAskedOfMe(view: TableView | null | undefined): boolean {
  return !!view?.request && view.you !== null && view.request.waiting.includes(view.you);
}

/**
 * A player asked the table to play a past deal again, or to stop a practice deal. The
 * others in a seat agree or say not now; the asker can take it back; watchers just see it.
 */
export function requestOverlay(model: Model): string {
  const online = model.online;
  const view = online?.view;
  const request = view?.request;
  if (!online || !view || !request) return "";
  const text = copy(model.lang);
  const what =
    request.kind === "practice"
      ? fill(text.practiceAsk, {
          name: request.name,
          r: request.rubber ?? 1,
          n: request.dealNumber ?? 1,
          from: practiceFrom(model.lang, request.step ?? 0, request.calls ?? 0),
        })
      : fill(text.stopAsk, { name: request.name });
  const names = request.waiting.map((seat) => view.seats.find((info) => info.seat === seat)?.name ?? compassName(model.lang, seat));
  const waiting = names.length ? `<p class="online-status">${esc(fill(text.requestWaiting, { names: names.join(", ") }))}</p>` : "";
  let actions = "";
  if (view.you === request.by) {
    actions = `<button type="button" data-action="online-request-answer" data-accept="0">${esc(text.takeBack)}</button>`;
  } else if (requestAskedOfMe(view)) {
    actions = `<button type="button" class="primary" data-action="online-request-answer" data-accept="1">${esc(text.agreeRequest)}</button>
      <button type="button" data-action="online-request-answer" data-accept="0">${esc(text.notNowRequest)}</button>`;
  }
  return `<div class="overlay"><article class="sheet coach-sheet request-sheet">
    <p class="eyebrow">${esc(fill(text.tableLine, { id: view.id }))}</p>
    <h2>${esc(request.kind === "practice" ? text.practiceAskTitle : text.stopAskTitle)}</h2>
    <p>${esc(what)}</p>
    ${waiting}
    ${online.error ? `<p class="online-error">${esc(online.error)}</p>` : ""}
    ${actions ? `<div class="sheet-actions">${actions}</div>` : ""}
  </article></div>`;
}

/** The result sheet after the table played a past deal again: this time against the original. */
export function onlinePracticeResultOverlay(model: Model, resultText: string): string {
  const view = model.online?.view;
  const practice = view?.practice;
  if (!practice || !model.sheetOpen || model.phase !== "result") return "";
  const text = copy(model.lang);
  const seated = view.you !== null;
  return `<div class="overlay"><div class="sheet result-sheet">
    <p class="eyebrow">${esc(`${text.practiceTitle} · ${onlineDealName(model.lang, practice.rubber, practice.dealNumber)}`)}</p>
    <h2>${esc(fill(text.practiceNow, { result: resultText }))}</h2>
    <p class="delta">${esc(fill(text.practiceOriginal, { result: practice.original }))}</p>
    ${model.online?.error ? `<p class="online-error">${esc(model.online.error)}</p>` : ""}
    <div class="sheet-actions">
      ${seated ? `<button type="button" class="primary" data-action="practice-again">${esc(text.practiceAgain)}</button>` : ""}
      <button type="button" data-action="replay-practice">${esc(text.replayOriginal)}</button>
      <button type="button" data-action="close-result">${esc(text.lookAtTable)}</button>
      ${seated ? `<button type="button" data-action="online-practice-stop">${esc(text.practiceLeave)}</button>` : ""}
    </div>
  </div></div>`;
}
