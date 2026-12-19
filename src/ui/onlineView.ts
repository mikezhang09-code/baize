import type { Seat } from "../engine/types";
import { SEATS } from "../engine/types";
import { shareUrl } from "../online/client";
import type { SeatInfo } from "../online/protocol";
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
  return "";
}

/** A short line for the table's header while a deal is on. */
export function onlineHeaderNote(model: Model): string {
  const online = model.online;
  if (!online) return "";
  const text = copy(model.lang);
  if (online.status === "lost") return text.lost;
  if (online.status === "waking") return text.waking;
  if (online.status === "resting") return text.resting;
  if (online.status === "polling") return text.polling;
  if (online.status === "connecting") return text.connecting;
  if (online.view?.notice) return online.view.notice;
  if (online.view && online.view.you === null) return text.watching;
  return "";
}

function seatRow(model: Model, info: SeatInfo): string {
  const text = copy(model.lang);
  const view = model.online!.view!;
  const mine = info.seat === view.you;
  const who = info.name ? (mine ? `${info.name} · ${text.you}` : info.away ? fill(text.away, { name: info.name }) : info.name) : text.robot;
  const action = !info.name && model.online!.token
    ? `<button type="button" data-action="online-sit" data-seat="${info.seat}">${esc(text.sitHere)}</button>`
    : "";
  return `<li class="lobby-seat${mine ? " mine" : ""}${info.name ? "" : " robot"}"><b>${esc(compassName(model.lang, info.seat))}</b><span>${esc(who)}</span>${action}</li>`;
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
      <p class="online-status">${esc(online.pause === "resting" || online.status === "resting" ? text.resting : online.pause === "waking" || online.status === "waking" ? text.waking : online.status === "lost" ? text.lost : text.connecting)}</p>
      <div class="intro-actions"><button type="button" data-action="online-solo">${esc(text.backToSolo)}</button></div>
    </div></div>`;
  }
  if (!online.token || !view) {
    return `<div class="intro"><div class="intro-lamp"></div><div class="intro-card online-card">
      <button type="button" class="lang-switch" data-action="lang">${esc(text.langSwitch)}</button>
      <p class="eyebrow">${esc(fill(text.tableLine, { id: online.link.table }))}</p>
      <h1>Baize</h1>
      <p class="lede">${esc(text.joinHelp)}</p>
      <label>${esc(text.nickname)} <input id="online-name" maxlength="20" autocomplete="nickname" value="${esc(online.name)}" /></label>
      ${statusLine(model)}
      <div class="intro-actions">
        <button type="button" class="primary" data-action="online-join" ${online.busy ? "disabled" : ""}>${esc(text.joinTable)}</button>
        <button type="button" data-action="online-solo">${esc(text.backToSolo)}</button>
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
    <ul class="lobby-seats">${SEATS.map((seat) => seatRow(model, view.seats.find((info) => info.seat === seat)!)).join("")}</ul>
    <p class="lede">${esc(seated ? text.lobbyHelp : text.watching)}</p>
    ${statusLine(model)}
    <div class="intro-actions">
      ${seated ? `<button type="button" class="primary" data-action="online-start">${esc(text.startRubber)}</button>` : ""}
      <button type="button" data-action="online-solo">${esc(text.backToSolo)}</button>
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
    <p class="field-help">${esc(text.serverHelp)}</p>
    <label class="field">${esc(text.nickname)} <input id="friends-name" maxlength="20" autocomplete="nickname" value="${esc(form.name)}" /></label>
    ${form.busy && form.pause ? `<p class="online-status">${esc(form.pause === "resting" ? text.resting : text.waking)}</p>` : form.error ? `<p class="online-error">${esc(form.error)}</p>` : ""}
    <div class="sheet-actions">
      <button type="button" class="primary" data-action="friends-create" ${form.busy ? "disabled" : ""}>${esc(text.createTable)}</button>
      <button type="button" data-action="friends-close">${esc(text.backToSolo)}</button>
    </div>
  </article></div>`;
}
