import { tableAudio } from "../audio";
import { chooseCall } from "../engine/ai/bid";
import { adviseCall, advisePlay } from "../engine/ai/coach";
import { leadHint } from "../engine/ai/playCard";
import { analyseCard, DEFAULT_SAMPLER, type SamplerOptions } from "../engine/ai/sampler";
import { cardWhy, emptyWhyLog, explainCall, playIndex, type CardWhy, type WhyLog } from "../engine/ai/why";
import { applyCall, contractOf, createAuction, isLegalCall, turnOf } from "../engine/auction";
import { cardKey, createDeck, dealHands, shuffle } from "../engine/cards";
import { applyPlay, declarerTrickCount, legalPlays, playerView, startPlay } from "../engine/play";
import { abandonRubber, applyDeal, newRubber, totals, vulnerability } from "../engine/rubber";
import { scoreDeal } from "../engine/scoring";
import type { Call, Card, Seat, Strain } from "../engine/types";
import { freshModel, type Model, type TableStash } from "./model";
import { addToArchive, buildRecord, canPlayFrom, clearArchive, loadArchive, parseRecord, positionAt, recordFileName, recordJson, removeFromArchive, stepCount, type DealRecord } from "./archive";
import { liveAdvice, playableSeat, renderApp } from "./render";
import { suggestedGuide } from "./playbook";
import { copy, fill, otherLang } from "./i18n";
import { activeLessons } from "./tutorial";
import { clearRubber, loadRubber, saveRubber } from "./saved";
import { dealFileName, dealMarkdown } from "./dealRecord";
import { parseWhyLog } from "./why";
import { cleanServer, createTable, fetchDeals, forgetLastTable, lastTable, saveLastTable, peekSeats, ServerError, type ServerPause, defaultServer, joinTable, linkFromUrl, rememberServer, saveName, savedName, savedToken, saveToken, sendAction, shareUrl, soloUrl, TableFeed, type LinkStatus, type TableLink } from "../online/client";
import type { TableAction, TableView } from "../online/protocol";
import { toScreen } from "../online/rotate";
import { swapAskedOfMe, tableShareUrl } from "./onlineView";
import { AiError, askAi, askAiChat, callPrompt, decisionStamp, followUpMessages, followUpsLeft, keyOf, MAX_QUESTION, listModels, loadModelList, modelOf, playPrompt, providerOf, saveAiSettings, saveModelList, type ProviderId } from "./coach";

/**
 * Robots play the last ten tricks by sampled double-dummy analysis, keeping the
 * layouts of the unseen cards that best fit the bidding and the cards played. A
 * decision stops solving new layouts after 350 ms and abandons one still running at
 * 700 ms, so a slower device solves fewer rather than keeping you waiting.
 */
const TABLE_SAMPLER: SamplerOptions = { ...DEFAULT_SAMPLER, maxMs: 350 };

let model: Model = freshModel();
let root: Element | null = null;
let ticket = 0;
/** The live link to an online table; null in the solo game. */
let feed: TableFeed | null = null;

export function mount(target: Element): void {
  root = target;
  root.addEventListener("click", onClick);
  root.addEventListener("change", onChange);
  root.addEventListener("input", onInput);
  // Coming back to a table that went to rest picks it up again.
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") wakeFeed();
    });
  }
  window.addEventListener("keydown", onKey);
  paint();
  // A table link opens that table. The solo rubber stays saved and untouched.
  const link = linkFromUrl(location.href);
  if (link) {
    enterOnline(link, savedToken(link));
    return;
  }
  // The first page always opens: it offers the saved rubber, a new one, and the last online table.
  if (location.hash === "#play") {
    if (!resumeRubber()) beginRubber();
    return;
  }
  showHome();
}

/** Pick the saved rubber up where it was left. Deals come from the seed, so the deal in hand is redealt as it was. */
function resumeRubber(): boolean {
  const saved = loadRubber();
  if (!saved) return false;
  model.resume = false;
  model.lastTable = null;
  model.seed = saved.seed;
  model.rubber = saved.rubber;
  model.history = saved.history;
  startDeal();
  return true;
}

/** The first page, with what can be picked up again. */
function showHome(): void {
  model.resume = !!loadRubber();
  model.lastTable = lastTable();
  paint();
}

/**
 * Back to the first page from the solo game. The rubber stays saved, and a practised
 * past deal is put away first so the rubber, not the practice deal, is what is kept.
 */
function goHome(): void {
  if (model.practice) restorePractice();
  ticket += 1;
  remember();
  const keep = model;
  model = { ...freshModel(), lang: keep.lang, muted: keep.muted, ai: keep.ai, aiModels: keep.aiModels, archive: keep.archive };
  showHome();
}

function remember(): void {
  if (model.online) return;
  // A practice deal never touches the saved rubber.
  if (model.rubber && !model.practice) saveRubber({ seed: model.seed, rubber: model.rubber, history: model.history });
}

function paint(): void {
  if (!root) return;
  // A question being typed to the coach survives the table repainting around it.
  const active = coachInput(typeof document !== "undefined" ? document.activeElement : null);
  const asking = active && root.contains(active)
    ? { where: active.dataset.where ?? "", start: active.selectionStart, end: active.selectionEnd }
    : null;
  root.innerHTML = renderApp(model);
  if (coachScroll) {
    coachScroll = false;
    root.querySelectorAll<HTMLElement>(".coach-thread").forEach((thread) => (thread.scrollTop = thread.scrollHeight));
  }
  if (asking) {
    const input = root.querySelector<HTMLInputElement>(`input.coach-question[data-where="${asking.where}"]`);
    if (input && !input.disabled) {
      input.focus();
      if (asking.start !== null) input.setSelectionRange(asking.start, asking.end ?? asking.start);
    }
  }
}

/** Set when a question or answer joins the coach's conversation, so the next paint shows its end. */
let coachScroll = false;

/** The box for a follow-up question to the coach, if that is what the element is. */
function coachInput(element: EventTarget | null): HTMLInputElement | null {
  if (typeof HTMLElement === "undefined" || !(element instanceof HTMLElement)) return null;
  return element.tagName === "INPUT" && element.classList.contains("coach-question") ? (element as HTMLInputElement) : null;
}

function onInput(event: Event): void {
  const input = coachInput(event.target);
  if (input) model.coachDraft = input.value;
}

function onKey(event: KeyboardEvent): void {
  const tag = event.target instanceof HTMLElement ? event.target.tagName : "";
  if (model.coachSettings && tag === "INPUT" && (event.key === "Enter" || event.key === "Escape")) {
    event.preventDefault();
    if (event.key === "Enter") saveCoachSettings();
    else closeReading();
    return;
  }
  // Enter sends the question, except while an input method is still composing (as in Chinese).
  const question = event.key === "Enter" && !event.isComposing && event.keyCode !== 229 ? coachInput(event.target) : null;
  if (question) {
    event.preventDefault();
    model.coachDraft = question.value;
    void askFollowUp();
    return;
  }
  if (tag === "INPUT" || tag === "TEXTAREA") return;
  // A robot's call or card is not a button, so Enter and Space open its note here.
  if ((event.key === "Enter" || event.key === " ") && event.target instanceof HTMLElement && event.target.dataset.action === "why") {
    event.preventDefault();
    event.target.click();
    return;
  }
  if (event.key === "Escape" && model.whyOpen) {
    event.preventDefault();
    model.whyOpen = null;
    paint();
    return;
  }
  if (model.archiveOpen && model.replay && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
    event.preventDefault();
    stepReplay(event.key === "ArrowRight" ? "next" : "prev");
    return;
  }
  if (event.key === "Escape") {
    if (reading()) {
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
  if ((event.key === "ArrowLeft" || event.key === "ArrowRight") && (model.phase === "result" || model.phase === "done") && model.play && !model.playbook && !model.rules && !model.convention && !model.tutorial && !model.sheetOpen) {
    event.preventDefault();
    const total = model.play.tricks.length;
    if (total === 0) return;
    const dir = event.key === "ArrowRight" ? 1 : -1;
    model.reviewTrick = Math.min(total - 1, Math.max(0, model.reviewTrick + dir));
    paint();
    return;
  }
  if (reading()) return;
  if (event.key === "Enter" && model.selected && model.phase === "play") {
    event.preventDefault();
    playSelected();
    return;
  }
  if (event.key !== "p" && event.key !== "P") return;
  if (model.phase !== "bid" || !model.auction || turnOf(model.auction) !== "S") return;
  event.preventDefault();
  submitCall({ type: "pass" });
}

function reading(): boolean {
  return model.playbook || model.rules || model.convention || model.tutorial || model.coachSettings || model.archiveOpen;
}

function openPlaybook(): void {
  model.playbook = true;
  model.rules = false;
  model.convention = false;
  model.tutorial = false;
  model.guide = suggestedGuide(model);
  paint();
}

function closeReading(): void {
  model.playbook = false;
  model.rules = false;
  model.convention = false;
  model.tutorial = false;
  model.coachSettings = false;
  model.keyStatus = null;
  model.archiveOpen = false;
  model.replay = null;
  model.archiveNote = null;
  model.confirmClear = false;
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

/** A table that rested after a long spell with no play listens again. */
function wakeFeed(): void {
  if (!feed?.resting) return;
  feed.start();
}

function onClick(event: Event): void {
  // Any tap on a table that went to rest picks it up again.
  wakeFeed();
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
    model.tutorial = false;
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
    model.tutorial = false;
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
  if (action === "why") {
    const ref = target.dataset.why ?? null;
    model.whyOpen = model.whyOpen === ref ? null : ref;
    paint();
    return;
  }
  if (action === "why-close") {
    model.whyOpen = null;
    paint();
    return;
  }
  if (onlineAction(action, target)) return;
  if (archiveAction(action, target)) return;
  // The rubber's own controls wait while a past deal is practised.
  if (model.practice && (action === "next" || action === "new" || action === "end" || action === "download" || action === "start")) return;
  if (action === "suggest") {
    suggest();
    return;
  }
  if (action === "hide-advice") {
    forgetAdvice();
    paint();
    return;
  }
  if (action === "bid-suggested") {
    const advice = liveAdvice(model);
    if (advice?.kind === "call") submitCall(advice.advice.call);
    return;
  }
  if (action === "explain") {
    void explain();
    return;
  }
  if (action === "ask-coach") {
    const input = coachInput(target.closest(".coach-panel")?.querySelector("input.coach-question") ?? null);
    if (input) model.coachDraft = input.value;
    void askFollowUp();
    return;
  }
  if (action === "open-coach") {
    openCoachSettings();
    return;
  }
  if (action === "close-coach") {
    // Leaving the sheet keeps what was typed, as Save would.
    readCoachInputs();
    saveAiSettings(model.ai);
    closeReading();
    return;
  }
  if (action === "coach-save") {
    saveCoachSettings();
    return;
  }
  if (action === "ai-provider" && target.dataset.provider) {
    readCoachInputs();
    model.ai = { ...model.ai, provider: target.dataset.provider as ProviderId };
    model.aiModels = loadModelList(model.ai.provider);
    model.keyStatus = null;
    paint();
    loadModelsIfMissing();
    return;
  }
  if (action === "coach-check") {
    void checkCoachKey();
    return;
  }
  if (action === "coach-remove") {
    readCoachInputs();
    const keys = { ...model.ai.keys };
    delete keys[model.ai.provider];
    model.ai = { ...model.ai, keys };
    model.aiModels = [];
    saveModelList(model.ai.provider, []);
    saveAiSettings(model.ai);
    model.keyStatus = { tone: "ok", text: copy(model.lang).keyRemoved };
    paint();
    return;
  }
  if (action === "lang") {
    model.lang = otherLang(model.lang);
    try {
      localStorage.setItem("baize-lang", model.lang);
    } catch {
      /* ignore */
    }
    paint();
    return;
  }
  if (action === "open-tutorial") {
    model.tutorial = true;
    model.track = "bid";
    model.playbook = false;
    model.rules = false;
    model.convention = false;
    model.lesson = 0;
    model.pick = null;
    model.storyStep = 0;
    paint();
    return;
  }
  if (action === "open-play-lesson") {
    model.tutorial = true;
    model.track = "play";
    model.playbook = false;
    model.rules = false;
    model.convention = false;
    model.lesson = 0;
    model.pick = null;
    model.storyStep = 0;
    paint();
    return;
  }
  if (action === "close-tutorial") {
    closeReading();
    return;
  }
  if (action === "lesson-choice" && target.dataset.choice) {
    if (!model.pick) model.pick = target.dataset.choice;
    paint();
    return;
  }
  if (action === "page-next") {
    turnPage(1);
    return;
  }
  if (action === "page-prev") {
    turnPage(-1);
    return;
  }
  if (action === "lesson-next") {
    turnLesson(1);
    return;
  }
  if (action === "lesson-prev") {
    turnLesson(-1);
    return;
  }
  if (action === "trick-prev" || action === "trick-next") {
    const total = model.play?.tricks.length ?? 0;
    if (total === 0) return;
    const dir = action === "trick-next" ? 1 : -1;
    model.reviewTrick = Math.min(total - 1, Math.max(0, model.reviewTrick + dir));
    paint();
    return;
  }
  if (action === "play-selected") {
    playSelected();
    return;
  }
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
  if (action === "home") {
    goHome();
    return;
  }
  if (action === "resume") {
    tableAudio.unlock();
    if (!resumeRubber()) showHome();
    return;
  }
  if (action === "back-to-table") {
    if (model.lastTable) location.assign(shareUrl(location.href, model.lastTable));
    return;
  }
  if (action === "start") {
    model.resume = false;
    model.lastTable = null;
    const input = root?.querySelector<HTMLInputElement>("#seed");
    const parsed = Number(input?.value);
    model.seed = Number.isFinite(parsed) && input?.value.trim() !== "" ? Math.floor(parsed) : model.seed;
    tableAudio.unlock();
    beginRubber();
    return;
  }
  if (action === "new") {
    tableAudio.unlock();
    // A new rubber needs a new seed; the old one would deal the same cards again.
    model.seed = freshSeed(model.seed);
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
    clearRubber();
    model.phase = "done";
    model.sheetOpen = true;
    model.confirmEnd = false;
    tableAudio.passedOut();
    paint();
    return;
  }
  if (action === "download") {
    downloadDeal();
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
  if (action === "bid-level") {
    const level = Number(target.dataset.level);
    if (level >= 1 && level <= 7) {
      model.bidLevel = level;
      paint();
    }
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

function turnPage(dir: 1 | -1): void {
  const lesson = activeLessons(model.track)[model.lesson];
  if (!lesson || lesson.kind !== "story") return;
  const next = model.storyStep + dir;
  if (next < 0 || next >= lesson.steps.length) return;
  model.storyStep = next;
  paint();
}

function turnLesson(dir: 1 | -1): void {
  const list = activeLessons(model.track);
  const next = model.lesson + dir;
  if (next < 0 || next >= list.length) return;
  model.lesson = next;
  model.pick = null;
  model.storyStep = 0;
  paint();
}

function playSelected(): void {
  if (!model.selected) return;
  chooseHumanCard(model.selected);
}

function freshSeed(previous: number): number {
  let seed = previous;
  while (seed === previous) seed = Math.floor(Math.random() * 1_000_000_000);
  return seed;
}

function downloadDeal(): void {
  if (!model.rubber || !model.hands || !model.auction || !model.score) return;
  // The rubber has already moved on to the next deal number once this deal was scored.
  const input = {
    seed: model.seed,
    dealNumber: model.rubber.dealNumber - 1,
    hands: model.hands,
    auction: model.auction,
    play: model.play,
    score: model.score,
    vulnerable: model.vulAtDeal,
    whys: model.whys,
  };
  saveFile(dealMarkdown(input), dealFileName(input), "text/markdown;charset=utf-8");
}

function saveFile(content: string, name: string, type: string): void {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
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
  model.tutorial = false;
  model.sheetOpen = false;
  startDeal();
}

function startDeal(): void {
  if (!model.rubber || model.rubber.rubberOver) return;
  ticket += 1;
  remember();
  model.vulAtDeal = vulnerability(model.rubber);
  model.hands = dealHands(shuffle(createDeck(), model.seed + model.rubber.dealNumber * 997), model.rubber.dealer);
  model.auction = createAuction(model.rubber.dealer);
  model.play = null;
  model.score = null;
  model.whys = emptyWhyLog();
  model.whyOpen = null;
  model.selected = null;
  model.reviewTrick = 0;
  model.sheetOpen = false;
  model.confirmEnd = false;
  forgetAdvice();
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
  if (model.online) {
    if (model.online.view?.you === null) return;
    model.bidLevel = null;
    forgetAdvice();
    void act({ type: "call", call });
    return;
  }
  model.auction = applyCall(model.auction, call);
  model.bidLevel = null;
  forgetAdvice();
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
        noteWhy("call", model.auction.calls.length, explainCall(seat, call, model.auction));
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
    // Think first, then wait out whatever is left of the usual pause, so a robot
    // that analyses the endgame does not feel slower than one that does not.
    after(40, () => {
      if (model.phase !== "play" || !model.play) return;
      const position = model.play;
      const started = performance.now();
      const robot = safeRobotCard();
      const rest = Math.max(0, 520 - (performance.now() - started));
      after(rest, () => {
        if (model.phase !== "play" || model.play !== position) return;
        if (robot) commitCard(robot.card, robot.why);
      });
    });
  }
}

function safeRobotCard(): { card: Card; why: CardWhy } | null {
  const play = model.play;
  if (!play) return null;
  const legal = legalPlays(play);
  if (legal.length === 0) return null;
  try {
    const opening = play.tricks.length === 0 && play.currentTrick.length === 0;
    const hint = opening && model.auction ? leadHint(model.auction, play.openingLeader) : null;
    const bidding = model.auction && model.vulAtDeal ? { auction: model.auction, vul: model.vulAtDeal } : null;
    const analysis = analyseCard(playerView(play), hint, TABLE_SAMPLER, bidding);
    const card = analysis.card;
    if (legal.some((candidate) => candidate.suit === card.suit && candidate.rank === card.rank)) {
      return { card, why: cardWhy(play, card, analysis.reason, analysis.closeCall) };
    }
  } catch {
    /* The table must not freeze if the robot offers a card it cannot play. */
  }
  const card = legal[0];
  return card ? { card, why: cardWhy(play, card, "rule") } : null;
}

/** Keep a robot's reason beside the call or card it explains. */
function noteWhy(kind: "call" | "card", index: number, why: WhyLog["calls"][number] | WhyLog["cards"][number]): void {
  const log = model.whys ?? (model.whys = emptyWhyLog());
  const list = (kind === "call" ? log.calls : log.cards) as unknown[];
  while (list.length < index) list.push(null);
  list[index] = why;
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
  if (model.online) {
    forgetAdvice();
    void act({ type: "card", card: { suit: card.suit, rank: card.rank } });
    return;
  }
  commitCard(card);
}

function commitCard(card: Card, why: CardWhy | null = null): void {
  if (!model.play) return;
  if (why) noteWhy("card", playIndex(model.play), why);
  const before = model.play.tricks.length;
  const position = model.play.currentTrick.length;
  model.play = applyPlay(model.play, card);
  model.selected = null;
  forgetAdvice();
  tableAudio.snap(position);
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
            partscore: model.practice ? model.practice.record.partscore : model.rubber?.below,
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
  if (model.practice) {
    finishPractice(score);
    return;
  }
  const before = totals(model.rubber);
  const dealNumber = model.rubber.dealNumber;
  const partscore = { ...model.rubber.below };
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
  remember();
  archiveDeal(score.resultText, dealNumber, partscore, before, after);
  model.selected = null;
  model.reviewTrick = 0;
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

function forgetAdvice(): void {
  model.advice = null;
  model.explanation = null;
  model.coachBusy = false;
  model.coachDraft = "";
}

/** Work out Baize's suggestion for the player's call or card, from what they can see. */
function suggest(): void {
  if (model.coachBusy) return;
  if (model.phase === "bid" && model.auction && model.hands && model.vulAtDeal) {
    if (model.auction.finished || turnOf(model.auction) !== "S") return;
    const advice = adviseCall("S", model.hands.S, model.auction, model.vulAtDeal);
    model.advice = { kind: "call", stamp: decisionStamp(model.auction, null), advice };
    model.explanation = null;
    model.coachDraft = "";
    // On small screens, open the bidding pad at the suggested level.
    if (advice.call.type === "bid") model.bidLevel = advice.call.level;
    paint();
    return;
  }
  if (model.phase !== "play" || !model.play || !playableSeat(model)) return;
  model.coachBusy = true;
  paint();
  const position = model.play;
  // Let the busy state show before the analysis takes the main thread.
  window.setTimeout(() => {
    if (model.play !== position || model.phase !== "play") {
      model.coachBusy = false;
      return;
    }
    const advice = advisePlay(playerView(position), model.auction, model.vulAtDeal, TABLE_SAMPLER);
    model.coachBusy = false;
    model.advice = { kind: "card", stamp: decisionStamp(model.auction, position), advice };
    model.explanation = null;
    model.coachDraft = "";
    model.selected = cardKey(advice.card);
    tableAudio.select();
    paint();
  }, 30);
}

/** Ask the player's AI provider, with their own key, to explain the suggestion in words. */
async function explain(): Promise<void> {
  const advice = liveAdvice(model);
  if (!advice || !model.auction) return;
  if (!keyOf(model.ai) && model.ai.provider !== "custom") {
    openCoachSettings();
    return;
  }
  let prompt: string;
  if (advice.kind === "call") {
    if (!model.hands || !model.vulAtDeal) return;
    prompt = callPrompt(model.lang, model.hands.S, model.auction, model.vulAtDeal, advice.advice, model.whys);
  } else {
    if (!model.play) return;
    prompt = playPrompt(model.lang, playerView(model.play), model.auction, model.vulAtDeal, advice.advice, model.whys);
  }
  const stamp = advice.stamp;
  model.explanation = { stamp, state: "loading", text: "", context: prompt, turns: [], asking: false, askError: null };
  paint();
  let result: { state: "done" | "error"; text: string };
  try {
    result = { state: "done", text: await askAi(model.ai, prompt) };
  } catch (error) {
    result = { state: "error", text: error instanceof AiError ? error.message : String(error) };
  }
  if (result.state === "error" && result.text === "Choose a model first") result.text = copy(model.lang).modelMissing;
  // The player may have moved on while the model was thinking.
  if (model.explanation?.stamp !== stamp || liveAdvice(model)?.stamp !== stamp) return;
  model.explanation = { ...model.explanation, ...result };
  paint();
}

/**
 * Send the player's follow-up question about the suggestion in front of them. The
 * conversation carries the same view of the table as the first explanation, so the
 * coach still sees only what the player may see, and it ends when the player moves on.
 */
async function askFollowUp(): Promise<void> {
  const explanation = model.explanation;
  const advice = liveAdvice(model);
  const question = model.coachDraft.trim().slice(0, MAX_QUESTION);
  if (!explanation || !advice || explanation.stamp !== advice.stamp) return;
  if (explanation.state !== "done" || !explanation.context || explanation.asking || !question) return;
  if (followUpsLeft(explanation) === 0) return;
  const messages = followUpMessages(explanation, question, model.lang);
  const turns = [...(explanation.turns ?? []), { question, answer: null }];
  const stamp = explanation.stamp;
  model.explanation = { ...explanation, turns, asking: true, askError: null };
  model.coachDraft = "";
  coachScroll = true;
  paint();
  let answer: string | null = null;
  let failure: string | null = null;
  try {
    answer = await askAiChat(model.ai, messages);
  } catch (error) {
    failure = error instanceof AiError ? error.message : String(error);
  }
  const now = model.explanation;
  if (!now || now.stamp !== stamp || liveAdvice(model)?.stamp !== stamp) return;
  const kept = [...(now.turns ?? [])];
  if (answer !== null) {
    kept[kept.length - 1] = { question, answer };
    model.explanation = { ...now, turns: kept, asking: false, askError: null };
  } else {
    // The question goes back in the box, so the player can send it again.
    kept.pop();
    if (!model.coachDraft) model.coachDraft = question;
    model.explanation = { ...now, turns: kept, asking: false, askError: failure === "Choose a model first" ? copy(model.lang).modelMissing : failure };
  }
  coachScroll = true;
  paint();
}

function readCoachInputs(): void {
  if (!model.coachSettings || !root) return;
  const value = (id: string) => root!.querySelector<HTMLInputElement>(`#${id}`)?.value.trim();
  const provider = model.ai.provider;
  const key = value("ai-key");
  const chosen = value("ai-model");
  const base = value("ai-base");
  const relay = value("ai-relay");
  const keys = { ...model.ai.keys };
  if (key !== undefined) {
    if (key) keys[provider] = key;
    else delete keys[provider];
  }
  const models = { ...model.ai.models };
  if (chosen !== undefined) {
    // The provider's default is kept implicit, so a later default change reaches the player.
    if (chosen && chosen !== providerOf(provider).defaultModel) models[provider] = chosen;
    else delete models[provider];
  }
  model.ai = {
    ...model.ai,
    keys,
    models,
    baseUrl: base ?? model.ai.baseUrl,
    relay: relay ?? model.ai.relay,
  };
}

function openCoachSettings(): void {
  model.coachSettings = true;
  model.keyStatus = null;
  model.aiModels = loadModelList(model.ai.provider);
  paint();
  loadModelsIfMissing();
}

/** With a key but no list yet, fetch the list so the player can pick instead of typing. */
function loadModelsIfMissing(): void {
  const ready = !!keyOf(model.ai) || (model.ai.provider === "custom" && !!model.ai.baseUrl);
  if (ready && !model.aiModels.length) void checkCoachKey(true);
}

function saveCoachSettings(): void {
  readCoachInputs();
  saveAiSettings(model.ai);
  const text = copy(model.lang);
  model.keyStatus = { tone: "ok", text: keyOf(model.ai) ? text.keySaved : text.keyRemoved };
  paint();
  loadModelsIfMissing();
}

/** Picking from the list saves at once, so the choice can't be lost by closing the sheet. */
function pickModel(): void {
  readCoachInputs();
  saveAiSettings(model.ai);
  model.keyStatus = { tone: "ok", text: fill(copy(model.lang).modelSet, { model: modelOf(model.ai) }) };
  paint();
}

/** Check the key by listing models. Quietly, when the sheet opens, the status says only that the list is loading. */
async function checkCoachKey(quiet = false): Promise<void> {
  if (!quiet) readCoachInputs();
  const text = copy(model.lang);
  if (!keyOf(model.ai) && model.ai.provider !== "custom") {
    model.keyStatus = { tone: "error", text: text.keyMissing };
    paint();
    return;
  }
  model.keyStatus = { tone: "busy", text: quiet ? text.modelsLoading : text.keyChecking };
  paint();
  const settings = model.ai;
  let status: Model["keyStatus"];
  try {
    const models = await listModels(settings);
    if (!quiet) saveAiSettings(settings);
    saveModelList(settings.provider, models);
    if (model.ai.provider === settings.provider) model.aiModels = models;
    status = { tone: "ok", text: quiet ? fill(text.keyWorks, { count: models.length }) : `${fill(text.keyWorks, { count: models.length })} ${text.keySaved}` };
  } catch (error) {
    status = { tone: "error", text: fill(text.keyFailed, { error: error instanceof Error ? error.message : String(error) }) };
  }
  // A provider switch while the list was loading makes this answer stale.
  if (model.ai.provider !== settings.provider) return;
  model.keyStatus = status;
  if (model.coachSettings) paint();
}

/** Keep the finished deal in the browser's archive. The game goes on if this fails. */
function archiveDeal(
  result: string,
  dealNumber: number,
  partscore: Record<"NS" | "EW", number>,
  before: Record<"NS" | "EW", number>,
  after: Record<"NS" | "EW", number>,
): void {
  if (!model.hands || !model.auction || !model.vulAtDeal) return;
  try {
    const record = buildRecord({
      seed: model.seed,
      dealNumber,
      hands: model.hands,
      auction: model.auction,
      play: model.play,
      vulnerable: model.vulAtDeal,
      partscore,
      result,
      before,
      after,
      whys: model.whys,
    });
    model.archive = addToArchive(record);
  } catch {
    /* a deal that cannot be archived is still a finished deal */
  }
}

function findRecord(id: string | undefined): DealRecord | null {
  if (!id) return null;
  return model.archive.find((record) => record.id === id) ?? null;
}

function openArchive(replay: { id: string; step: number } | null = null, records: DealRecord[] = loadArchive()): void {
  model.archive = records;
  model.archiveOpen = true;
  model.replay = replay;
  model.archiveNote = null;
  model.confirmClear = false;
  model.rules = false;
  model.convention = false;
  model.playbook = false;
  model.tutorial = false;
  model.coachSettings = false;
  model.sheetOpen = false;
  paint();
}

function stepReplay(to: string): void {
  if (!model.replay) return;
  const record = findRecord(model.replay.id);
  if (!record) return;
  const total = stepCount(record);
  const step = model.replay.step;
  const next = to === "first" ? 0 : to === "last" ? total : to === "next" ? step + 1 : step - 1;
  model.replay = { id: record.id, step: Math.min(total, Math.max(0, next)) };
  paint();
}

/** Handle the past-deals sheet and practice buttons. True when the action was one of them. */
function archiveAction(action: string | undefined, target: HTMLElement): boolean {
  switch (action) {
    case "open-archive":
      if (model.online) void openTableDeals(null);
      else openArchive();
      return true;
    case "close-archive":
      closeReading();
      return true;
    case "replay-open": {
      const record = findRecord(target.dataset.id);
      if (record) {
        model.replay = { id: record.id, step: 0 };
        model.confirmClear = false;
        paint();
      }
      return true;
    }
    case "replay-latest": {
      const record = model.archive[0];
      openArchive(record ? { id: record.id, step: 0 } : null);
      return true;
    }
    case "replay-practice": {
      const practice = model.practice;
      if (practice && !model.archive.some((record) => record.id === practice.record.id)) {
        model.archive = [practice.record, ...model.archive];
      }
      if (practice) {
        model.archiveOpen = true;
        model.replay = { id: practice.record.id, step: practice.step };
        model.sheetOpen = false;
        paint();
      }
      return true;
    }
    case "replay-back":
      model.replay = null;
      paint();
      return true;
    case "replay-step":
      stepReplay(target.dataset.to ?? "next");
      return true;
    case "archive-json": {
      const record = findRecord(target.dataset.id);
      if (record) saveFile(recordJson(record), recordFileName(record), "application/json");
      return true;
    }
    case "archive-delete": {
      const id = target.dataset.id;
      if (id) {
        model.archive = removeFromArchive(id);
        if (model.replay?.id === id) model.replay = null;
        paint();
      }
      return true;
    }
    case "archive-clear":
      if (!model.confirmClear) {
        model.confirmClear = true;
        paint();
        return true;
      }
      model.archive = clearArchive();
      model.confirmClear = false;
      model.replay = null;
      paint();
      return true;
    case "play-from-here": {
      const record = model.replay ? findRecord(model.replay.id) : null;
      if (record && model.replay) startPractice(record, model.replay.step);
      return true;
    }
    case "practice-again":
      if (model.practice) startPractice(model.practice.record, model.practice.step);
      return true;
    case "practice-leave":
      leavePractice();
      return true;
    default:
      return false;
  }
}

function onChange(event: Event): void {
  if (event.target instanceof HTMLSelectElement && event.target.id === "ai-model") {
    pickModel();
    return;
  }
  const input = event.target instanceof HTMLInputElement ? event.target : null;
  if (!input || input.id !== "archive-file") return;
  const file = input.files?.[0];
  if (!file) return;
  void file.text().then(
    (raw) => {
      let record: DealRecord | null = null;
      try {
        record = parseRecord(JSON.parse(raw) as unknown);
      } catch {
        record = null;
      }
      if (!record) {
        model.archiveNote = copy(model.lang).badJson;
        paint();
        return;
      }
      model.archive = addToArchive(record);
      model.archiveNote = null;
      model.replay = { id: record.id, step: 0 };
      paint();
    },
    () => {
      model.archiveNote = copy(model.lang).badJson;
      paint();
    },
  );
}

function takeStash(): TableStash {
  return {
    phase: model.phase,
    seed: model.seed,
    rubber: model.rubber,
    history: model.history,
    hands: model.hands,
    auction: model.auction,
    play: model.play,
    score: model.score,
    vulAtDeal: model.vulAtDeal,
    reviewTrick: model.reviewTrick,
    sheetOpen: model.sheetOpen,
    whys: model.whys ?? emptyWhyLog(),
  };
}

/**
 * Play a past deal again from a chosen call or card: the same hands, with everything
 * before that point as it happened, and the robots deciding afresh from there. The
 * rubber in progress is put aside and comes back untouched.
 */
function startPractice(record: DealRecord, step: number): void {
  if (!canPlayFrom(record, step)) return;
  // A robot's card or a trick being gathered would be lost mid-step; wait for the table to settle.
  if (!model.practice && (model.phase === "shuffle" || model.phase === "resolve")) return;
  const stash = model.practice?.stash ?? takeStash();
  let position;
  try {
    position = positionAt(record, step);
  } catch {
    return;
  }
  ticket += 1;
  model.practice = { record, step, stash };
  // The header and score pad need a rubber to draw; a stand-in is used when none is in play.
  if (!model.rubber) model.rubber = newRubber(record.seed);
  model.hands = position.hands;
  model.vulAtDeal = { ...record.vulnerable };
  model.auction = position.auction;
  model.play = position.play;
  model.score = null;
  // Reasons for the calls and cards kept from the record; the robots add their own from here.
  const calls = Math.min(step, record.calls.length);
  model.whys = {
    calls: (record.whys?.calls ?? []).slice(0, calls),
    cards: (record.whys?.cards ?? []).slice(0, Math.max(0, step - record.calls.length)),
  };
  model.whyOpen = null;
  model.selected = null;
  model.reviewTrick = 0;
  model.sheetOpen = false;
  model.confirmEnd = false;
  model.bidLevel = null;
  forgetAdvice();
  model.archiveOpen = false;
  model.replay = null;
  model.archiveNote = null;
  model.confirmClear = false;
  model.rules = false;
  model.convention = false;
  model.playbook = false;
  model.tutorial = false;
  model.coachSettings = false;
  model.phase = position.play ? "play" : "bid";
  tableAudio.shuffle();
  paint();
  advance();
}

function finishPractice(score: ReturnType<typeof scoreDeal>): void {
  model.score = score;
  model.selected = null;
  model.reviewTrick = 0;
  model.sheetOpen = true;
  model.phase = "result";
  if (!score.contract) tableAudio.passedOut();
  else if (!score.made) tableAudio.down();
  else tableAudio.made(false, score.contract.level >= 6);
  paint();
}

/** Put the rubber back exactly as it was when practice began. */
function leavePractice(): void {
  if (!restorePractice()) return;
  paint();
  // The robots pick up where they were waiting.
  if (model.phase === "bid" || model.phase === "play") advance();
}

/** Put the rubber back as it was before the past deal was practised. */
function restorePractice(): boolean {
  const practice = model.practice;
  if (!practice) return false;
  ticket += 1;
  const stash = practice.stash;
  model.practice = null;
  model.phase = stash.phase;
  model.seed = stash.seed;
  model.rubber = stash.rubber;
  model.history = stash.history;
  model.hands = stash.hands;
  model.auction = stash.auction;
  model.play = stash.play;
  model.score = stash.score;
  model.vulAtDeal = stash.vulAtDeal;
  model.whys = stash.whys;
  model.whyOpen = null;
  model.reviewTrick = stash.reviewTrick;
  model.sheetOpen = stash.sheetOpen;
  model.selected = null;
  model.confirmEnd = false;
  model.bidLevel = null;
  forgetAdvice();
  model.archiveOpen = false;
  model.replay = null;
  return true;
}

/* ---------- Playing with friends at a table on the game server ---------- */

function onlineText() {
  return copy(model.lang);
}

/** Handle the buttons of online play. True when the action was one of them. */
function onlineAction(action: string | undefined, target: HTMLElement): boolean {
  switch (action) {
    case "friends-open": {
      const page = new URL(location.href);
      model.friends = { server: defaultServer(page), name: savedName(), error: null, busy: false };
      paint();
      return true;
    }
    case "friends-close":
      model.friends = null;
      paint();
      return true;
    case "friends-create":
      void createFromForm();
      return true;
    case "friends-server": {
      // Fill the address in place, so a nickname being typed is kept.
      const input = root?.querySelector<HTMLInputElement>("#friends-server");
      const url = target.dataset.server ?? "";
      if (input && url && model.friends) {
        input.value = url;
        model.friends.server = url;
        root?.querySelectorAll<HTMLElement>('[data-action="friends-server"]').forEach((button) => button.setAttribute("aria-pressed", String(button === target)));
      }
      return true;
    }
    default:
      break;
  }
  const online = model.online;
  if (!online) return false;
  switch (action) {
    case "online-join":
      void joinFromForm();
      return true;
    case "online-sit": {
      const seat = seatFrom(target);
      if (seat) void act({ type: "sit", seat });
      return true;
    }
    case "online-pick": {
      const seat = seatFrom(target);
      if (seat) {
        online.pick = seat;
        paint();
      }
      return true;
    }
    case "online-swap": {
      const seat = seatFrom(target);
      if (seat) void act({ type: "swap", seat });
      return true;
    }
    case "online-swap-answer": {
      const seat = seatFrom(target);
      if (seat) void act({ type: "swap-answer", seat, accept: target.dataset.accept === "1" });
      return true;
    }
    case "online-leave":
      void act({ type: "leave" });
      return true;
    case "online-seats-open":
      online.seatsOpen = true;
      online.error = null;
      paint();
      return true;
    case "online-seats-close":
      online.seatsOpen = false;
      paint();
      return true;
    case "online-start":
      tableAudio.unlock();
      void act({ type: "start" });
      return true;
    case "online-copy":
      copyTableLink();
      return true;
    case "online-resume":
      // wakeFeed() at the top of onClick already started the feed again.
      paint();
      return true;
    case "home":
    case "online-solo":
      // Leave the table for the first page. The seat stays ours: after a short grace a
      // robot plays it, and the table link (or "Back to table" on the first page) takes it back.
      feed?.stop();
      feed = null;
      location.assign(soloUrl(location.href));
      return true;
    case "next":
      void act({ type: "next" });
      return true;
    case "new":
      void act({ type: "new" });
      return true;
    case "end":
      if (!model.confirmEnd) {
        model.confirmEnd = true;
        paint();
        return true;
      }
      model.confirmEnd = false;
      void act({ type: "end" });
      return true;
    case "download":
      downloadOnlineDeal();
      return true;
    case "replay-latest":
      void openTableDeals("latest");
      return true;
    case "replay-practice": {
      const practice = online.view?.practice;
      void openTableDeals(practice ? { id: practice.deal, step: practice.step } : null);
      return true;
    }
    case "play-from-here": {
      const record = model.replay ? findRecord(model.replay.id) : null;
      if (record && model.replay) void askTablePractice(record.id, model.replay.step);
      return true;
    }
    case "practice-again": {
      const practice = online.view?.practice;
      if (practice) void act({ type: "practice", deal: practice.deal, step: practice.step });
      return true;
    }
    case "online-practice-stop":
      void act({ type: "practice-stop" });
      return true;
    case "online-request-answer":
      void act({ type: "practice-answer", accept: target.dataset.accept === "1" });
      return true;
    case "start":
    case "practice-leave":
      // The solo game's own controls do nothing at an online table.
      return true;
    default:
      return false;
  }
}

/** A table the server no longer has is not offered on the first page again. */
function forgetGoneTable(link: TableLink): void {
  const last = lastTable();
  if (last && last.table === link.table && last.server === link.server) forgetLastTable();
}

function seatFrom(target: HTMLElement): Seat | null {
  const seat = target.dataset.seat;
  return seat === "N" || seat === "E" || seat === "S" || seat === "W" ? seat : null;
}

function enterOnline(link: TableLink, token: string | null): void {
  model.online = { link, token, view: null, status: "connecting", name: savedName(), error: null, busy: false };
  model.phase = "intro";
  paint();
  if (token) void claimSeat(link, model.online.name, token);
  else void loadSeats();
}

/** Before joining, read who sits where so the page can offer the free seats. */
async function loadSeats(): Promise<void> {
  const online = model.online;
  if (!online) return;
  try {
    const peek = await peekSeats(online.link, (pause) => {
      if (model.online !== online || online.pause === pause) return;
      online.pause = pause;
      paint();
    });
    if (model.online !== online || online.token) return;
    online.pause = null;
    online.peek = peek;
    const free = (["S", "N", "E", "W"] as Seat[]).filter((seat) => {
      const info = peek.seats.find((entry) => entry.seat === seat);
      return info && !info.name && !info.next;
    });
    if (!online.pick || !free.includes(online.pick)) online.pick = free[0] ?? null;
    paint();
  } catch (error) {
    if (model.online !== online || online.token) return;
    online.pause = null;
    // Without the seats the page still joins, at the first free seat.
    const message = error instanceof Error ? error.message : String(error);
    if (message === "no such table") {
      online.error = onlineText().tableGone;
      forgetGoneTable(online.link);
    }
    paint();
  }
}

/** Sit at the table: with a token, take the same seat back. */
async function claimSeat(link: TableLink, name: string, token: string | null): Promise<void> {
  const online = model.online;
  if (!online) return;
  online.busy = true;
  online.error = null;
  paint();
  try {
    const reply = await joinTable(link, name, token, token ? undefined : (online.pick ?? undefined), (pause) => {
      if (model.online !== online || online.pause === pause) return;
      online.pause = pause;
      paint();
    });
    saveToken(link, reply.token);
    saveLastTable(link);
    online.token = reply.token;
    online.busy = false;
    online.pause = null;
    startFeed(link, reply.token);
  } catch (error) {
    online.busy = false;
    online.pause = null;
    const message = error instanceof Error ? error.message : String(error);
    online.error = message === "no such table" ? onlineText().tableGone : pauseMessage(error) ?? message;
    if (message === "no such table") {
      online.token = null;
      forgetGoneTable(link);
    }
    else if (token) online.token = token;
    paint();
  }
}

async function joinFromForm(): Promise<void> {
  const online = model.online;
  if (!online || online.busy) return;
  const name = root?.querySelector<HTMLInputElement>("#online-name")?.value.trim() ?? "";
  online.name = name;
  saveName(name);
  tableAudio.unlock();
  await claimSeat(online.link, name, null);
}

async function createFromForm(): Promise<void> {
  const form = model.friends;
  if (!form || form.busy) return;
  const server = cleanServer(root?.querySelector<HTMLInputElement>("#friends-server")?.value ?? "");
  const name = root?.querySelector<HTMLInputElement>("#friends-name")?.value.trim() ?? "";
  form.server = server || (root?.querySelector<HTMLInputElement>("#friends-server")?.value ?? "");
  form.name = name;
  if (!server) {
    form.error = onlineText().serverMissing;
    paint();
    return;
  }
  form.busy = true;
  form.error = null;
  paint();
  tableAudio.unlock();
  try {
    const reply = await createTable(server, name, (pause) => {
      if (model.friends !== form || form.pause === pause) return;
      form.pause = pause;
      paint();
    });
    rememberServer(server);
    saveName(name);
    const link: TableLink = { server, table: reply.id };
    saveToken(link, reply.token);
    saveLastTable(link);
    history.replaceState(null, "", shareUrl(location.href, link));
    model.friends = null;
    model.online = { link, token: reply.token, view: null, status: "connecting", name, error: null, busy: false };
    model.phase = "intro";
    paint();
    startFeed(link, reply.token);
  } catch (error) {
    form.busy = false;
    form.pause = null;
    form.error = pauseMessage(error) ?? (error instanceof Error ? error.message : String(error));
    paint();
  }
}

/** A friendly line for a game server that is waking or resting, else null. */
function pauseMessage(error: unknown): string | null {
  const pause: ServerPause | null = error instanceof ServerError ? error.pause : null;
  if (pause === "resting") return onlineText().resting;
  if (pause === "waking") return onlineText().stillWaking;
  return null;
}

function startFeed(link: TableLink, token: string): void {
  feed?.stop();
  feed = new TableFeed(link, token, applyView, (status: LinkStatus) => {
    if (!model.online || model.online.status === status) return;
    model.online.status = status;
    if (!model.coachSettings) paint();
  });
  feed.start();
}

async function act(action: TableAction): Promise<string | null> {
  const online = model.online;
  if (!online?.token) return null;
  wakeFeed();
  const problem = await sendAction(online.link, online.token, action);
  if (model.online !== online) return null;
  const error = !problem ? null : problem.pause === "resting" ? onlineText().resting : problem.pause === "waking" ? onlineText().stillWaking : problem.message;
  online.error = error;
  if (error && !model.coachSettings) paint();
  return error;
}

/**
 * Open the table's own past deals, read from the server: the list, the newest deal,
 * or one deal at a given step.
 */
async function openTableDeals(target: "latest" | { id: string; step: number } | null): Promise<void> {
  const online = model.online;
  if (!online?.token) return;
  let records: DealRecord[];
  try {
    const raw = await fetchDeals(online.link, online.token);
    records = raw.map(parseRecord).filter((record): record is DealRecord => record !== null);
  } catch (error) {
    if (model.online !== online) return;
    const message = error instanceof Error ? error.message : String(error);
    online.error = /practice deal/.test(message) ? onlineText().dealsBusy : pauseMessage(error) ?? message;
    paint();
    return;
  }
  if (model.online !== online) return;
  online.error = null;
  const replay =
    target === "latest"
      ? records[0]
        ? { id: records[0].id, step: 0 }
        : null
      : target && records.some((record) => record.id === target.id)
        ? target
        : null;
  openArchive(replay, records);
}

/** Ask the table to play a past deal again from this step. The sheet stays open if the server says no. */
async function askTablePractice(id: string, step: number): Promise<void> {
  model.archiveNote = null;
  const error = await act({ type: "practice", deal: id, step });
  if (!model.online) return;
  if (error) {
    model.archiveNote = error;
    paint();
    return;
  }
  model.archiveOpen = false;
  model.replay = null;
  paint();
}

function cardsPlayed(view: { play: { tricks: unknown[]; currentTrick: unknown[] } | null }): number {
  return view.play ? view.play.tricks.length * 4 + view.play.currentTrick.length : 0;
}

/** Draw a new view from the server, turned so this player sits South. */
function applyView(view: TableView): void {
  const online = model.online;
  if (!online) return;
  const before = online.view;
  online.view = view;
  online.error = null;
  // Someone asked to change seats with this player: show the seats so they can answer.
  if (view.phase !== "lobby" && swapAskedOfMe(view) && !swapAskedOfMe(before)) online.seatsOpen = true;
  if (view.phase === "lobby") {
    model.phase = "intro";
    if (!model.coachSettings) paint();
    return;
  }
  const oldPhase = model.phase;
  const oldCalls = before?.auction?.calls.length ?? 0;
  const oldCards = before ? cardsPlayed(before) : 0;
  const screen = toScreen(view);
  model.rubber = screen.rubber;
  model.history = screen.history;
  model.hands = screen.hands;
  model.auction = screen.auction;
  model.play = screen.play;
  model.score = screen.score;
  model.vulAtDeal = screen.vulAtDeal;
  model.whys = parseWhyLog(view.whys) ?? emptyWhyLog();
  model.phase = view.phase;
  const newDeal = view.phase === "shuffle" && oldPhase !== "shuffle";
  // Back from a practice deal: the real deal's result is there to open again, not pushed up.
  if (before?.practice && !view.practice) {
    model.sheetOpen = false;
    model.reviewTrick = 0;
  }
  if (newDeal) {
    tableAudio.shuffle();
    // A practice deal starts for everyone: the past-deals sheet closes so nobody holds all four hands of it.
    if (view.practice) {
      model.archiveOpen = false;
      model.replay = null;
      model.archiveNote = null;
    }
    model.selected = null;
    model.reviewTrick = 0;
    model.sheetOpen = false;
    model.confirmEnd = false;
    model.bidLevel = null;
    model.whyOpen = null;
    online.seatsOpen = false;
    forgetAdvice();
  }
  const calls = view.auction?.calls.length ?? 0;
  if (!newDeal && calls > oldCalls && view.auction) {
    tableAudio.call(view.auction.calls[calls - 1]!.call);
    forgetAdvice();
  }
  const cards = cardsPlayed(view);
  if (!newDeal && cards > oldCards) {
    tableAudio.snap((cards - 1) % 4);
    forgetAdvice();
  }
  if (view.phase === "play" && oldPhase === "resolve") tableAudio.gather();
  const over = view.phase === "result" || view.phase === "done";
  if (over && oldPhase !== "result" && oldPhase !== "done" && model.score) {
    model.sheetOpen = true;
    model.reviewTrick = 0;
    model.confirmEnd = false;
    if (!model.score.contract) tableAudio.passedOut();
    else if (!model.score.made) tableAudio.down();
    else tableAudio.made(false, model.score.contract.level >= 6);
  }
  // A card picked on an earlier turn is dropped when it can no longer be played.
  if (model.selected) {
    const seat = playableSeat(model);
    const ok = seat && model.play ? legalPlays(model.play, seat).some((card) => cardKey(card) === model.selected) : false;
    if (!ok) model.selected = null;
  }
  // Typing in the coach sheet must not be wiped by the table moving on.
  if (!model.coachSettings) paint();
}

function copyTableLink(): void {
  const online = model.online;
  if (!online) return;
  const url = tableShareUrl(model);
  const done = () => {
    if (model.online !== online) return;
    online.copied = true;
    paint();
    window.setTimeout(() => {
      online.copied = false;
      if (model.online === online && !model.coachSettings) paint();
    }, 2000);
  };
  if (navigator.clipboard) {
    navigator.clipboard.writeText(url).then(done, () => selectLinkField());
  } else {
    selectLinkField();
  }
}

function selectLinkField(): void {
  const input = root?.querySelector<HTMLInputElement>("#online-link");
  input?.focus();
  input?.select();
}

/** The deal as the server sent it, with the real compass seats, for the Markdown file. */
function downloadOnlineDeal(): void {
  const view = model.online?.view;
  if (!view?.rubber || !view.hands || !view.auction || !view.score) return;
  const input = {
    seed: 0,
    dealNumber: view.rubber.dealNumber - 1,
    hands: view.hands,
    auction: view.auction,
    play: view.play,
    score: view.score,
    vulnerable: view.vulAtDeal,
    whys: parseWhyLog(view.whys),
  };
  saveFile(dealMarkdown(input), dealFileName(input), "text/markdown;charset=utf-8");
}
