import { tableAudio } from "../audio";
import { chooseCall } from "../engine/ai/bid";
import { chooseCard } from "../engine/ai/playCard";
import { applyCall, contractOf, createAuction, isLegalCall, turnOf } from "../engine/auction";
import { createDeck, dealHands, shuffle } from "../engine/cards";
import { applyPlay, declarerTrickCount, legalPlays, startPlay } from "../engine/play";
import { abandonRubber, applyDeal, newRubber, totals, vulnerability } from "../engine/rubber";
import { scoreDeal } from "../engine/scoring";
import type { Call, Card, Seat, Strain } from "../engine/types";
import { freshModel, type Model } from "./model";
import { playableSeat, renderApp } from "./render";
import { suggestedGuide } from "./playbook";

let model: Model = freshModel();
let root: Element | null = null;
let ticket = 0;

export function mount(target: Element): void {
  root = target;
  root.addEventListener("click", onClick);
  window.addEventListener("keydown", onKey);
  paint();
  if (location.hash === "#play") beginRubber();
}

function paint(): void {
  if (!root) return;
  root.innerHTML = renderApp(model);
}

function onKey(event: KeyboardEvent): void {
  const tag = event.target instanceof HTMLElement ? event.target.tagName : "";
  if (tag === "INPUT" || tag === "TEXTAREA") return;
  if (event.key === "Escape") {
    if (model.playbook || model.rules || model.convention) {
      event.preventDefault();
      closeReading();
      return;
    }
    if (model.sheetOpen) {
      model.sheetOpen = false;
      paint();
    }
    return;
  }
  if (event.key === "?" || event.key === "h" || event.key === "H") {
    event.preventDefault();
    if (model.playbook) closeReading();
    else openPlaybook();
    return;
  }
  if (model.playbook || model.rules || model.convention) return;
  if (event.key !== "p" && event.key !== "P") return;
  if (model.phase !== "bid" || !model.auction || turnOf(model.auction) !== "S") return;
  event.preventDefault();
  submitCall({ type: "pass" });
}

function reading(): boolean {
  return model.playbook || model.rules || model.convention;
}

function openPlaybook(): void {
  model.playbook = true;
  model.rules = false;
  model.convention = false;
  model.guide = suggestedGuide(model);
  paint();
}

function closeReading(): void {
  model.playbook = false;
  model.rules = false;
  model.convention = false;
  paint();
}

/** Wait, but hold the table still while a guide is open so the text is not redrawn away. */
function after(ms: number, fn: () => void): void {
  const token = ticket;
  window.setTimeout(function tick() {
    if (token !== ticket) return;
    if (reading()) {
      window.setTimeout(tick, 180);
      return;
    }
    fn();
  }, ms);
}

function onClick(event: Event): void {
  const target = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-action]") : null;
  if (!target) return;
  const action = target.dataset.action;
  if (action === "sound") {
    model.muted = tableAudio.toggleMute();
    paint();
    return;
  }
  if (action === "open-rules") {
    model.rules = true;
    model.convention = false;
    model.playbook = false;
    paint();
    return;
  }
  if (action === "close-rules") {
    closeReading();
    return;
  }
  if (action === "open-convention") {
    model.convention = true;
    model.rules = false;
    model.playbook = false;
    paint();
    return;
  }
  if (action === "close-convention") {
    closeReading();
    return;
  }
  if (action === "open-playbook") {
    if (model.playbook) closeReading();
    else openPlaybook();
    return;
  }
  if (action === "close-playbook") {
    closeReading();
    return;
  }
  if (action === "guide") {
    const guide = target.dataset.guide;
    if (guide === "plan" || guide === "trump" || guide === "nt" || guide === "defense" || guide === "habits") {
      model.guide = guide;
      paint();
    }
    return;
  }
  if (action === "noop") return;
  if (action === "close-result") {
    model.sheetOpen = false;
    paint();
    return;
  }
  if (action === "show-result") {
    model.sheetOpen = true;
    paint();
    return;
  }
  if (action === "start") {
    const input = root?.querySelector<HTMLInputElement>("#seed");
    const parsed = Number(input?.value);
    model.seed = Number.isFinite(parsed) && input?.value.trim() !== "" ? Math.floor(parsed) : model.seed;
    tableAudio.unlock();
    beginRubber();
    return;
  }
  if (action === "new") {
    tableAudio.unlock();
    model.history = [];
    model.confirmEnd = false;
    beginRubber();
    return;
  }
  if (action === "end") {
    if (!model.rubber || model.rubber.rubberOver) return;
    if (!model.confirmEnd) {
      model.confirmEnd = true;
      paint();
      return;
    }
    ticket += 1;
    model.rubber = abandonRubber(model.rubber);
    model.phase = "done";
    model.sheetOpen = true;
    model.confirmEnd = false;
    tableAudio.passedOut();
    paint();
    return;
  }
  if (action === "next") {
    if (!model.rubber || model.rubber.rubberOver) return;
    startDeal();
    return;
  }
  if (action === "call" && target.dataset.call) {
    const kind = target.dataset.call;
    const call: Call =
      kind === "double" ? { type: "double" } : kind === "redouble" ? { type: "redouble" } : { type: "pass" };
    submitCall(call);
    return;
  }
  if (action === "bid") {
    const level = Number(target.dataset.level);
    const strain = target.dataset.strain as Strain;
    submitCall({ type: "bid", level, strain });
    return;
  }
  if (action === "card" && target.dataset.key) chooseHumanCard(target.dataset.key);
}

function beginRubber(): void {
  ticket += 1;
  model.rubber = newRubber(model.seed);
  model.history = [];
  model.score = null;
  model.confirmEnd = false;
  model.rules = false;
  model.convention = false;
  model.playbook = false;
  model.sheetOpen = false;
  startDeal();
}

function startDeal(): void {
  if (!model.rubber || model.rubber.rubberOver) return;
  ticket += 1;
  model.vulAtDeal = vulnerability(model.rubber);
  model.hands = dealHands(shuffle(createDeck(), model.seed + model.rubber.dealNumber * 997), model.rubber.dealer);
  model.auction = createAuction(model.rubber.dealer);
  model.play = null;
  model.score = null;
  model.selected = null;
  model.sheetOpen = false;
  model.confirmEnd = false;
  model.phase = "shuffle";
  tableAudio.shuffle();
  paint();
  after(900, () => {
    if (!model.rubber) return;
    model.phase = "bid";
    paint();
    advance();
  });
}

function submitCall(call: Call): void {
  if (model.phase !== "bid" || !model.auction || !model.hands || !model.vulAtDeal) return;
  if (turnOf(model.auction) !== "S") return;
  if (!isLegalCall(model.auction, call)) return;
  model.auction = applyCall(model.auction, call);
  tableAudio.call(call);
  paint();
  advance();
}

function advance(): void {
  if (model.phase === "bid" && model.auction && model.hands && model.vulAtDeal) {
    if (!model.auction.finished) {
      const seat = turnOf(model.auction);
      if (seat === "S") {
        paint();
        return;
      }
      after(460, () => {
        if (!model.auction || model.phase !== "bid") return;
        const call = chooseCall(seat, model.hands![seat], model.auction, model.vulAtDeal!);
        model.auction = applyCall(model.auction, call);
        tableAudio.call(call);
        paint();
        advance();
      });
      return;
    }
    beginPlay();
    return;
  }
  if (model.phase === "play" && model.play && !model.play.finished) {
    const seat = model.play.turn;
    if (humanMayPlaySeat(seat)) {
      paint();
      return;
    }
    after(560, () => {
      if (model.phase !== "play" || !model.play) return;
      commitCard(chooseCard(model.play));
    });
  }
}

function humanMayPlaySeat(seat: Seat): boolean {
  if (!model.play) return false;
  if (model.play.dummy === "S") return false;
  if (model.play.contract.declarer === "S") return seat === "S" || seat === model.play.dummy;
  return seat === "S";
}

function beginPlay(): void {
  if (!model.auction || !model.hands || !model.vulAtDeal || !model.rubber) return;
  const contract = contractOf(model.auction);
  if (!contract) {
    finishDeal(
      scoreDeal({ contract: null, tricksWonByDeclarer: 0, hands: model.hands, vulnerable: model.vulAtDeal }),
    );
    return;
  }
  model.play = startPlay(contract, model.hands);
  model.phase = "play";
  model.selected = null;
  paint();
  advance();
}

function chooseHumanCard(key: string): void {
  if (!model.play || model.phase !== "play") return;
  const seat = playableSeat(model);
  if (!seat) return;
  const card = model.play.hands[seat].find((candidate) => `${candidate.suit}${candidate.rank}` === key);
  if (!card) return;
  const legal = legalPlays(model.play, seat).some(
    (candidate) => candidate.suit === card.suit && candidate.rank === card.rank,
  );
  if (!legal) return;
  if (model.selected !== key) {
    model.selected = key;
    tableAudio.select();
    paint();
    return;
  }
  commitCard(card);
}

function commitCard(card: Card): void {
  if (!model.play) return;
  const before = model.play.tricks.length;
  model.play = applyPlay(model.play, card);
  model.selected = null;
  tableAudio.snap();
  if (model.play.tricks.length > before) {
    model.phase = "resolve";
    paint();
    after(820, () => {
      if (!model.play) return;
      tableAudio.gather();
      if (model.play.finished) {
        finishDeal(
          scoreDeal({
            contract: model.play.contract,
            tricksWonByDeclarer: declarerTrickCount(model.play),
            hands: model.hands!,
            vulnerable: model.vulAtDeal!,
            partscore: model.rubber?.below,
          }),
        );
        return;
      }
      model.phase = "play";
      paint();
      advance();
    });
    return;
  }
  paint();
  advance();
}

function finishDeal(score: ReturnType<typeof scoreDeal>): void {
  if (!model.rubber || !model.auction) return;
  const before = totals(model.rubber);
  const games = model.rubber.nsGames + model.rubber.ewGames;
  model.rubber = applyDeal(model.rubber, score);
  const after = totals(model.rubber);
  model.score = score;
  model.history.push({
    deal: model.history.length + 1,
    dealer: model.auction.dealer,
    text: score.resultText,
    ns: after.NS - before.NS,
    ew: after.EW - before.EW,
    game: model.rubber.nsGames + model.rubber.ewGames > games,
  });
  model.selected = null;
  model.sheetOpen = true;
  model.phase = model.rubber.rubberOver ? "done" : "result";
  if (!score.contract) tableAudio.passedOut();
  else if (!score.made) tableAudio.down();
  else {
    const side = score.declaringSide;
    const game = Boolean(model.history[model.history.length - 1]?.game || (side && score.below[side] >= 100));
    tableAudio.made(game, score.contract.level >= 6);
  }
  if (model.rubber.rubberOver && !model.rubber.abandoned) {
    window.setTimeout(() => tableAudio.rubber(), 700);
  }
  paint();
}
