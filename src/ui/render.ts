import { describeCall, formatContract, legalCalls, turnOf } from "../engine/auction";
import { cardKey, formatRank, handDiagram, isRed, SUIT_GLYPH } from "../engine/cards";
import { legalPlays as legalCards } from "../engine/play";
import { totals } from "../engine/rubber";
import type { Call, Card, Seat, Strain, Suit } from "../engine/types";
import { SEATS } from "../engine/types";
import type { Model } from "./model";
import { playbookOverlay } from "./playbook";

export function humanMayPlay(model: Model, seat: Seat): boolean {
  const play = model.play;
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

const SEAT_LABEL: Record<Seat, string> = { N: "North", E: "East", S: "South", W: "West" };
const ROLE: Record<Seat, string> = { N: "Partner", E: "Opponent", S: "You", W: "Opponent" };

function esc(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
}

function suitClass(suit: Suit): string {
  return isRed(suit) ? "red" : "black";
}

function cardHtml(
  card: Card,
  opts: { mini?: boolean; playable?: boolean; selected?: boolean; dim?: boolean; trump?: boolean; gap?: boolean; index?: number },
): string {
  const classes = [
    "card",
    suitClass(card.suit),
    opts.mini ? "mini" : "",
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
  return model.hands?.[seat] ?? [];
}

function handCards(model: Model, seat: Seat, mini: boolean): string {
  const cards = visibleCards(model, seat);
  const trump = model.play && model.play.trump ? model.play.trump : null;
  const active = playableSeat(model) === seat;
  const legal = new Set(active && model.play ? legalCards(model.play, seat).map(cardKey) : []);
  let last: Suit | null = null;
  return cards
    .map((card, index) => {
      const gap = last !== null && last !== card.suit;
      last = card.suit;
      const key = cardKey(card);
      const playable = active && legal.has(key);
      return cardHtml(card, {
        mini,
        playable,
        selected: model.selected === key,
        dim: active && !playable,
        trump: trump === card.suit,
        gap,
        index: mini ? undefined : index,
      });
    })
    .join("");
}

function seatBlock(model: Model, seat: Seat, where: "north" | "east" | "west"): string {
  const vul = model.vulAtDeal?.[seat === "N" || seat === "S" ? "NS" : "EW"] ?? false;
  const dealer = model.auction?.dealer === seat;
  const turn = (model.phase === "bid" && model.auction && !model.auction.finished && turnOf(model.auction) === seat) ||
    ((model.phase === "play" || model.phase === "resolve") && model.play?.turn === seat);
  const review = model.phase === "result" || model.phase === "done";
  const dummy = review || (model.play?.dummy === seat && !!model.play.dummyVisible);
  const count = visibleCards(model, seat).length;
  const cards = dummy
    ? `<div class="dummy ${where}">${handCards(model, seat, true)}</div>`
    : backStack(count, SEAT_LABEL[seat]);
  return `<div class="seat ${where} ${turn ? "turn" : ""}">
    <div class="plaque ${vul ? "vul" : ""}">
      <span>${SEAT_LABEL[seat]}</span>
      <small>${ROLE[seat]}</small>
      ${dealer ? `<i class="chip">D</i>` : ""}
      ${vul ? "<b>Vul</b>" : ""}
    </div>
    ${cards}
  </div>`;
}

function latestCalls(model: Model): Record<Seat, Call | null> {
  const found: Record<Seat, Call | null> = { N: null, E: null, S: null, W: null };
  if (!model.auction) return found;
  for (const entry of model.auction.calls) found[entry.seat] = entry.call;
  return found;
}

function callTile(call: Call | null): string {
  if (!call) return `<div class="call-tile empty">·</div>`;
  const kind = call.type === "pass" ? "pass" : call.type === "double" ? "x" : call.type === "redouble" ? "xx" : call.type === "bid" && isRedStrain(call.strain) ? "red" : "black";
  return `<div class="call-tile ${kind}">${esc(describeCall(call))}</div>`;
}

function isRedStrain(strain: Strain): boolean {
  return strain === "H" || strain === "D";
}

function center(model: Model): string {
  const showPlay = model.play && (model.phase === "play" || model.phase === "resolve" || model.phase === "result" || model.phase === "done");
  if (showPlay && model.play) {
    const showLast = model.phase !== "play";
    const trick = showLast ? model.play.tricks[model.play.tricks.length - 1]?.cards ?? [] : model.play.currentTrick;
    const winner = showLast ? model.play.tricks[model.play.tricks.length - 1]?.winner : null;
    const bySeat = new Map(trick.map((play) => [play.seat, play]));
    const slot = (seat: Seat) => {
      const play = bySeat.get(seat);
      const body = play ? cardHtml(play.card, { mini: true }) : `<div class="slot-ghost"></div>`;
      return `<div class="slot ${seat.toLowerCase()} ${winner === seat ? "won" : ""}">${body}</div>`;
    };
    const ns = (model.play.tricksWon.N ?? 0) + (model.play.tricksWon.S ?? 0);
    const ew = (model.play.tricksWon.E ?? 0) + (model.play.tricksWon.W ?? 0);
    const contract = formatContract(model.play.contract);
    return `<div class="center">
      ${slot("N")}${slot("E")}${slot("S")}${slot("W")}
      <p class="contract-pill">${esc(contract)} by ${model.play.contract.declarer}<br><span>NS ${ns} · EW ${ew}</span></p>
    </div>`;
  }
  const calls = latestCalls(model);
  return `<div class="center bidding">
    ${SEATS.map((seat) => `<div class="slot ${seat.toLowerCase()}">${callTile(calls[seat])}</div>`).join("")}
    <p class="contract-pill">${model.auction && turnOf(model.auction) === "S" && model.auction.calls.length === 0 ? "Your opening call" : model.auction?.calls.length ? "Auction" : "Waiting for the first call"}</p>
  </div>`;
}

function auctionRows(model: Model): string {
  if (!model.auction) return "";
  const dealerIndex = SEATS.indexOf(model.auction.dealer);
  const cells: (string | null)[] = Array.from({ length: dealerIndex }, () => null);
  for (const entry of model.auction.calls) cells.push(describeCall(entry.call));
  while (cells.length % 4 !== 0) cells.push(null);
  const rows: string[] = [];
  for (let i = 0; i < cells.length; i += 4) {
    rows.push(`<tr>${cells.slice(i, i + 4).map((cell) => `<td class="${cell === "Pass" ? "pass" : ""}">${cell ? esc(cell) : ""}</td>`).join("")}</tr>`);
  }
  if (rows.length === 0) rows.push(`<tr><td colspan="4" class="quiet">No calls yet</td></tr>`);
  return `<table class="auction"><thead><tr>${SEATS.map((seat) => `<th>${seat}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table>`;
}

function biddingBox(model: Model): string {
  if (model.phase !== "bid" || !model.auction || model.auction.finished || turnOf(model.auction) !== "S") {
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
      return `<button type="button" class="bid${red}" data-action="bid" data-level="${level}" data-strain="${strain}" ${ok ? "" : "disabled"}>${level}${label}</button>`;
    });
    rows.push(`<span class="lvl">${level}</span>${buttons.join("")}`);
  }
  return `<div class="bidding-box">
    <p>Your call</p>
    <div class="grid">${rows.join("")}</div>
    <div class="calls">
      <button type="button" class="pass" data-action="call" data-call="pass">Pass</button>
      <button type="button" class="double" data-action="call" data-call="double" ${canX ? "" : "disabled"}>Double</button>
      <button type="button" class="redouble" data-action="call" data-call="redouble" ${canXX ? "" : "disabled"}>Redouble</button>
    </div>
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
  const cell = (n: number) => (n ? String(n) : "·");
  return `<section class="pad">
    <header><span>We · NS</span><span>They · EW</span></header>
    <p class="pad-label">Above the line</p>
    <p class="pad-row"><span>${cell(above.NS)}</span><span>${cell(above.EW)}</span></p>
    <div class="pad-rule"></div>
    <p class="pad-label">Games already won</p>
    <p class="pad-row games"><span>${dots(model.rubber.nsGames)}</span><span>${dots(model.rubber.ewGames)}</span></p>
    <p class="pad-row banked"><span>${cell(banked.NS)}</span><span>${cell(banked.EW)}</span></p>
    <div class="pad-rule"></div>
    <p class="below-label">This game <small>100 makes a game</small></p>
    <div class="meters"><div class="meter">${meter("NS")}</div><div class="meter">${meter("EW")}</div></div>
    <p class="parts"><span>${below.NS}</span><span>${below.EW}</span></p>
    <div class="totals"><strong>${total.NS}</strong><strong>${total.EW}</strong></div>
    <div class="log-wrap"><table class="log"><tbody>${rows || `<tr><td colspan="4" class="quiet">No deals yet</td></tr>`}</tbody></table></div>
  </section>`;
}

function prompt(model: Model): string {
  if (model.phase === "shuffle") return "The deck is cut and dealt, one card at a time, starting on the dealer’s left.";
  if (model.phase === "bid" && model.auction) {
    if (turnOf(model.auction) === "S" && !model.auction.finished) {
      return "Your call. Choose a bid from the box, or pass. Double is only against an opponent’s bid.";
    }
    const seat = turnOf(model.auction);
    return `${SEAT_LABEL[seat]} is considering a call.`;
  }
  if (model.phase === "resolve" && model.play) {
    const winner = model.play.tricks[model.play.tricks.length - 1]?.winner;
    return winner ? `${SEAT_LABEL[winner]} wins the trick and will lead next.` : "";
  }
  if (model.phase === "play" && model.play) {
    if (model.play.dummy === "S") return "You are dummy. Your cards stay face up and your partner plays them.";
    const seat = model.play.turn;
    if (!humanMayPlay(model, seat)) return `${SEAT_LABEL[seat]} to play.`;
    if (seat === model.play.dummy) return "Play from dummy. Click a card to lift it, then click again.";
    if (model.play.tricks.length === 0 && model.play.currentTrick.length === 0) {
      return "Your opening lead. Dummy appears after the card hits the table.";
    }
    return "Your card. Follow the suit led if you have it. Click once to choose, again to play.";
  }
  return "";
}

function southRail(model: Model): string {
  const vul = model.vulAtDeal?.NS ?? false;
  const dealer = model.auction?.dealer === "S";
  const turn = playableSeat(model) === "S" || (model.phase === "bid" && model.auction && turnOf(model.auction) === "S");
  const faceDown = model.phase === "shuffle";
  const cards = faceDown
    ? `<div class="fan">${Array.from({ length: 13 }, () => `<div class="card back"></div>`).join("")}</div>`
    : `<div class="fan">${handCards(model, "S", false)}</div>`;
  return `<div class="rail ${turn ? "your-turn" : ""}">
    <div class="plaque south-plaque ${vul ? "vul" : ""}">
      <span>South</span><small>You</small>
      ${dealer ? `<i class="chip">D</i>` : ""}
      ${vul ? "<b>Vul</b>" : ""}
    </div>
    <p class="prompt" aria-live="polite">${esc(prompt(model))}</p>
    ${cards}
  </div>`;
}

function diagram(model: Model): string {
  if (!model.hands) return "";
  const block = (seat: Seat) => `<div class="hand ${seat.toLowerCase()}"><h3>${SEAT_LABEL[seat]}</h3>${handDiagram(model.hands![seat]).map((line) => `<p>${esc(line)}</p>`).join("")}</div>`;
  return `<div class="diagram">${block("N")}<div class="diagram-mid">${block("W")}<div class="diagram-result"></div>${block("E")}</div>${block("S")}</div>`;
}

function resultOverlay(model: Model): string {
  if (!model.sheetOpen || (model.phase !== "result" && model.phase !== "done") || !model.rubber) return "";
  if (model.phase === "result" && !model.score) return "";
  const score = model.score;
  const total = totals(model.rubber);
  const last = model.history[model.history.length - 1];
  const delta = last ? `We ${last.ns >= 0 ? "+" : ""}${last.ns} · They ${last.ew >= 0 ? "+" : ""}${last.ew}` : "";
  const honors = score?.honors ? `<p class="honors">${esc(score.honors.reason)} · ${score.honors.side} +${score.honors.points}</p>` : "";
  const rubberNote = model.phase === "done"
    ? `<p class="rubber-note">${rubberSummary(model)}</p><button type="button" class="primary" data-action="new">New rubber</button>`
    : `<button type="button" class="primary" data-action="next">Next deal</button>`;
  return `<div class="overlay"><div class="sheet result-sheet">
    <p class="eyebrow">${model.phase === "done" ? "Rubber" : `Deal ${model.history.length}`}</p>
    <h2>${esc(score?.resultText ?? "Rubber ended")}</h2>
    <p class="delta">${esc(delta)}</p>
    ${honors}
    <p class="running">Rubber total · We ${total.NS} · They ${total.EW}</p>
    ${diagram(model)}
    <div class="sheet-actions">${rubberNote}<button type="button" data-action="close-result">Look at the table</button></div>
  </div></div>`;
}

function rubberSummary(model: Model): string {
  const rubber = model.rubber!;
  const gameSide = rubber.nsGames >= 2 ? "North–South" : rubber.ewGames >= 2 ? "East–West" : "Neither side";
  if (rubber.abandoned) {
    return "Stopped early. The only side with a game scores 300, and the only side with a partscore scores 100. The higher total wins.";
  }
  const winner = rubber.winner === "NS" ? "You and your partner take the rubber." : rubber.winner === "EW" ? "East–West take the rubber on points." : "The rubber is a tie.";
  const bonusSide = rubber.nsGames >= 2 ? "NS" : "EW";
  const bonus = (bonusSide === "NS" ? rubber.ewGames : rubber.nsGames) === 0 ? 700 : 500;
  return `${gameSide} won two games and the ${bonus} rubber bonus. ${winner}`;
}

function rulesOverlay(): string {
  return `<div class="overlay"><article class="sheet rules">
    <p class="eyebrow">The laws, in brief</p>
    <h2>Rubber bridge at this table</h2>
    <p>Four players, two partnerships. North sits across from you. A deal is 13 cards each from a 52-card deck, dealt clockwise from the dealer’s left. Aces are high. In the auction, clubs rank below diamonds, then hearts, spades, and notrump.</p>
    <h3>Auction</h3>
    <p>A call is pass, double, redouble, or a bid of a level (1–7) and a strain. Each bid must outrank the one before it. Double applies only to the opponents’ last bid, and redouble only to a double of your side’s bid. A later bid cancels them. Four passes throw the deal in. After a bid, three passes close the auction.</p>
    <p>Declarer is the first player on the contracting side who named the final strain. The partner is dummy. The left-hand opponent leads, dummy is faced, and declarer plays both of those hands. You must follow suit. Highest card of the suit led wins unless a trump is played.</p>
    <h3>Score</h3>
    <p>Only bid tricks go below the line: 20 in a minor, 30 in a major, and 40 then 30 in notrump. Doubled contracts double that; redoubled ones multiply by four. One hundred below the line is a game, a line is drawn, and that side is vulnerable next time. Overtricks, the 50 or 100 for a successful double, slam bonuses, honors, and penalties sit above the line.</p>
    <p>Doubled undertricks are 100 then 200, 200, then 300 when not vulnerable, and 200 then 300 when vulnerable. Redoubled penalties are twice that. A small slam made is 500 or 750; a grand slam is 1000 or 1500. Two games end the rubber: 700 if the opponents have none, otherwise 500. The higher total wins, even if the other side took the games. Stopped early, the only side with a game scores 300 and the only side with a partscore scores 100.</p>
    <p>Four trump honors in one hand score 100, five score 150, and four aces in one hand at notrump score 150. This is rubber scoring. It is not duplicate, so there is no 300 or 500 instant game bonus.</p>
    <h3>What the robots promise</h3>
    <p>Five-card majors, better minor, 15–17 1NT, Stayman and transfers, a strong 2♣, and weak twos and threes. They never look at a hand the laws would hide.</p>
    <button type="button" class="primary" data-action="close-rules">Back to the table</button>
  </article></div>`;
}

function conventionOverlay(): string {
  return `<div class="overlay"><article class="sheet rules">
    <p class="eyebrow">Partnership agreement</p>
    <h2>Plain Standard American</h2>
    <ul>
      <li>Open 1 of a suit with 12 or more points. Majors promise five cards. With no major, open the longer minor; 4–4 is diamonds, 3–3 is clubs.</li>
      <li>1NT is 15–17 balanced. 2♣ asks for a four-card major. 2♦ and 2♥ are transfers to hearts and spades. 2NT invites, 3NT is game.</li>
      <li>2NT opening is 20–21 balanced. 2♣ is strong, about 22 or more, and 2♦ is the waiting reply.</li>
      <li>A raise of partner’s major is 6–9 at the two level, 10–12 at the three level, and game with more.</li>
      <li>A response in a new suit at the one level shows about 6 points. At the two level it shows about 10.</li>
      <li>Weak two-bids are a six-card suit and about 6–10 points. Three-level bids are seven cards and less than an opening hand.</li>
      <li>An overcall is a five-card suit. A double of an opening suit bid is for takeout: shortage there, and support for the other suits.</li>
    </ul>
    <p>The robots follow this card. You may bid what you like; partner will read your calls in this language.</p>
    <button type="button" class="primary" data-action="close-convention">Close</button>
  </article></div>`;
}

function intro(model: Model): string {
  return `<div class="intro">
    <div class="intro-lamp"></div>
    <div class="intro-card">
      <p class="eyebrow">Four seats · one cloth</p>
      <h1>Baize</h1>
      <p class="lede">Rubber bridge. You sit South. Bid a contract with your partner, then take the tricks you promised. The score lives below the line until someone makes a game.</p>
      <label>Deal seed <input id="seed" inputmode="numeric" value="${model.seed}" aria-label="Deal seed" /></label>
      <div class="intro-actions">
        <button type="button" class="primary" data-action="start">Sit South and deal</button>
        <button type="button" data-action="open-playbook">打法</button>
        <button type="button" data-action="open-rules">The laws</button>
        <button type="button" data-action="open-convention">Our agreement</button>
      </div>
    </div>
  </div>`;
}

export function renderApp(model: Model): string {
  const overlays = model.playbook
    ? playbookOverlay(model)
    : model.rules
      ? rulesOverlay()
      : model.convention
        ? conventionOverlay()
        : resultOverlay(model);
  if (model.phase === "intro" || !model.rubber || !model.hands || !model.auction) {
    return `${intro(model)}${overlays}`;
  }
  const total = totals(model.rubber);
  return `<div class="shell">
    <header class="top">
      <div class="brand"><span>Baize</span><small>Rubber · seed ${model.seed}</small></div>
      <div class="live-score"><span>We ${total.NS}</span><span>They ${total.EW}</span></div>
      <div class="top-actions">
        <button type="button" data-action="sound">${model.muted ? "Sound off" : "Sound on"}</button>
        ${model.phase === "result" ? `<button type="button" data-action="next">Next deal</button>` : ""}
        ${(model.phase === "result" || model.phase === "done") && !model.sheetOpen ? `<button type="button" data-action="show-result">Result</button>` : ""}
        <button type="button" data-action="open-playbook" title="打法说明书，快捷键 ?">打法</button>
        <button type="button" data-action="open-convention">Agreement</button>
        <button type="button" data-action="open-rules">Laws</button>
        ${model.phase === "done" ? `<button type="button" data-action="new">New rubber</button>` : ""}
        ${model.rubber && !model.rubber.rubberOver ? `<button type="button" data-action="end">${model.confirmEnd ? "End rubber now" : "Leave rubber"}</button>` : ""}
      </div>
    </header>
    <div class="layout">
      <section class="stage">
        <div class="felt-wrap">
          ${seatBlock(model, "N", "north")}
          ${seatBlock(model, "W", "west")}
          <div class="table">${center(model)}</div>
          ${seatBlock(model, "E", "east")}
        </div>
        ${southRail(model)}
      </section>
      <aside class="dock">
        <h2>Auction</h2>
        ${auctionRows(model)}
        ${biddingBox(model)}
        <h2>Score</h2>
        ${scorePad(model)}
      </aside>
    </div>
  </div>${overlays}`;
}
