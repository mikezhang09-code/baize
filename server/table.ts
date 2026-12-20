import { chooseCall } from "../src/engine/ai/bid";
import { leadHint } from "../src/engine/ai/playCard";
import { analyseCard, DEFAULT_SAMPLER, type SamplerOptions } from "../src/engine/ai/sampler";
import { cardWhy, emptyWhyLog, explainCall, playIndex, type CardWhy, type WhyLog } from "../src/engine/ai/why";
import { applyCall, contractOf, createAuction, isLegalCall, turnOf } from "../src/engine/auction";
import { createDeck, dealHands, sameCard, shuffle } from "../src/engine/cards";
import { applyPlay, declarerTrickCount, legalPlays, playerView, startPlay } from "../src/engine/play";
import { abandonRubber, applyDeal, newRubber, totals, vulnerability } from "../src/engine/rubber";
import { scoreDeal } from "../src/engine/scoring";
import { ARCHIVE_LIMIT, buildRecord, canPlayFrom, positionAt, type DealRecord } from "../src/ui/archive";
import {
  SEATS,
  type AuctionState,
  type Call,
  type Card,
  type DealScore,
  type PlayState,
  type RubberState,
  type Seat,
  type Side,
} from "../src/engine/types";
import {
  cleanName,
  HIDDEN_CARD,
  type OnlineHistoryRow,
  type OnlinePhase,
  practiceCanStart,
  type SeatInfo,
  type SeatOffer,
  seatsCanMove,
  type TableAction,
  type TableRequest,
  type TableView,
} from "../src/online/protocol";

/** How the table waits. The server uses real timers; tests run every wait at once. */
export interface Clock {
  now(): number;
  later(fn: () => void, ms: number): void;
}

export const realClock: Clock = {
  now: () => Date.now(),
  later: (fn, ms) => {
    setTimeout(fn, ms);
  },
};

export interface Pacing {
  shuffleMs: number;
  callMs: number;
  cardMs: number;
  trickMs: number;
  /** A player who drops off gets this long to come back before a robot takes their turn. */
  graceMs: number;
}

export const TABLE_PACING: Pacing = { shuffleMs: 900, callMs: 600, cardMs: 550, trickMs: 1000, graceMs: 30_000 };

/** The robots think as they do in the browser: at most 350 ms a card in the endgame. */
const SERVER_SAMPLER: SamplerOptions = { ...DEFAULT_SAMPLER, maxMs: 350 };

interface Player {
  token: string;
  name: string;
  /** Open event streams from this player's pages. */
  links: number;
  awaySince: number | null;
  /** A seat picked during a deal, taken when the next deal starts. */
  pending: Seat | null;
  /** When the seat was picked: the first to pick a seat gets it. */
  pendingAt: number;
}

/** The table as it stood when a practice deal began, to go back to afterwards. */
interface Stash {
  phase: OnlinePhase;
  hands: Record<Seat, Card[]> | null;
  auction: AuctionState | null;
  play: PlayState | null;
  score: DealScore | null;
  vulAtDeal: Record<Side, boolean> | null;
  whys: WhyLog;
}

interface Practice {
  record: DealRecord;
  step: number;
  stash: Stash;
}

interface Request {
  kind: "practice" | "stop";
  by: Seat;
  deal?: DealRecord;
  step?: number;
  /** Seats that have said yes, the asker's included. */
  agreed: Set<Seat>;
}

export type ActResult = { ok: true } | { ok: false; error: string };

function randomSeed(): number {
  const words = new Uint32Array(1);
  globalThis.crypto.getRandomValues(words);
  return words[0]! % 1_000_000_000;
}

export function newToken(): string {
  const bytes = new Uint8Array(18);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function blank(cards: Card[]): Card[] {
  return cards.map(() => HIDDEN_CARD);
}

/**
 * One table of rubber bridge shared online. Players sit by nickname; robots fill the
 * other seats and take a player's turn if they drop off for too long. The deal never
 * leaves the table: each seat is sent only the cards it may see.
 */
export class Table {
  readonly id: string;
  readonly created: number;
  lastActive: number;
  version = 0;
  phase: OnlinePhase = "lobby";
  private seats: Record<Seat, Player | null> = { N: null, E: null, S: null, W: null };
  /** Tokens of people watching without a seat. */
  private watchers = new Map<string, Player>();
  /** Requests to change seats, made between deals. */
  private offers: SeatOffer[] = [];
  private picks = 0;
  private seed = randomSeed();
  private rubber: RubberState | null = null;
  private history: OnlineHistoryRow[] = [];
  private hands: Record<Seat, Card[]> | null = null;
  private auction: AuctionState | null = null;
  private play: PlayState | null = null;
  private score: DealScore | null = null;
  private vulAtDeal: Record<Side, boolean> | null = null;
  private notice: string | null = null;
  /** The robots' reasons this deal. Each is added as its call or card is made, so it is never ahead of the table. */
  private whys: WhyLog = emptyWhyLog();
  /** Bumped whenever the table moves on, so a wait that was scheduled earlier does nothing. */
  private ticket = 0;
  private listeners = new Set<() => void>();
  /** Finished deals at this table, newest first, to replay and to play again. */
  private deals: DealRecord[] = [];
  /** Which rubber at this table, from 1, so past deals can be told apart. */
  private rubberNumber = 0;
  /** Set while the table plays a past deal again. Nothing it does reaches the rubber. */
  private practice: Practice | null = null;
  /** A practice or stop request waiting for the other players. */
  private request: Request | null = null;

  constructor(
    id: string,
    private clock: Clock = realClock,
    private pacing: Pacing = TABLE_PACING,
  ) {
    this.id = id;
    this.created = clock.now();
    this.lastActive = this.created;
  }

  /** Called after every change, so the server can send each page its new view. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private changed(notice: string | null = null): void {
    this.version += 1;
    this.notice = notice;
    this.lastActive = this.clock.now();
    for (const listener of [...this.listeners]) listener();
  }

  /** The seat a token holds, null for a watcher, undefined for a token this table does not know. */
  seatOf(token: string): Seat | null | undefined {
    for (const seat of SEATS) if (this.seats[seat]?.token === token) return seat;
    if (this.watchers.has(token)) return null;
    return undefined;
  }

  private playerOf(token: string): Player | undefined {
    for (const seat of SEATS) if (this.seats[seat]?.token === token) return this.seats[seat]!;
    return this.watchers.get(token);
  }

  humanCount(): number {
    return SEATS.filter((seat) => this.seats[seat]).length;
  }

  /** Anyone with a page open at this table. */
  connectedCount(): number {
    let count = 0;
    for (const seat of SEATS) if ((this.seats[seat]?.links ?? 0) > 0) count += 1;
    for (const watcher of this.watchers.values()) if (watcher.links > 0) count += 1;
    return count;
  }

  /**
   * Take a seat. A known token gets its own seat back. Otherwise the requested seat if
   * a robot has it, or the first such seat going South, North, East, West; with all
   * four taken, the newcomer watches. Someone who joins during a deal watches it and
   * sits down when the next deal starts, so nobody joins halfway through a hand.
   */
  join(rawName: string, wanted?: Seat, token?: string): { token: string; seat: Seat | null; pending?: Seat } {
    if (token) {
      const seat = this.seatOf(token);
      if (seat !== undefined) {
        const player = this.playerOf(token)!;
        const name = cleanName(rawName);
        if (name && name !== player.name) {
          player.name = name;
          this.changed();
        }
        return player.pending ? { token, seat, pending: player.pending } : { token, seat };
      }
    }
    const name = cleanName(rawName) || "Guest";
    const player: Player = { token: newToken(), name, links: 0, awaySince: this.clock.now(), pending: null, pendingAt: 0 };
    const order: Seat[] = wanted ? [wanted, "S", "N", "E", "W"] : ["S", "N", "E", "W"];
    const seat = order.find((candidate) => !this.seats[candidate] && !this.claimant(candidate)) ?? null;
    if (seat && seatsCanMove(this.phase)) {
      this.seats[seat] = player;
      this.changed(`${name} sits ${seat}`);
      this.step();
      return { token: player.token, seat };
    }
    this.watchers.set(player.token, player);
    if (seat) {
      player.pending = seat;
      player.pendingAt = ++this.picks;
    }
    this.changed(seat ? `${name} sits ${seat} from the next deal` : `${name} is watching`);
    this.step();
    return seat ? { token: player.token, seat: null, pending: seat } : { token: player.token, seat: null };
  }

  /** The player waiting to take this seat at the next deal, if any. */
  private claimant(seat: Seat): Player | undefined {
    for (const player of this.everyone()) if (player.pending === seat) return player;
    return undefined;
  }

  private everyone(): Player[] {
    const seated = SEATS.map((seat) => this.seats[seat]).filter((player): player is Player => !!player);
    return [...seated, ...this.watchers.values()];
  }

  /** Put a player in an empty seat, from their old seat or from watching. */
  private place(player: Player, seat: Seat): void {
    const from = this.seatOf(player.token);
    if (from) this.seats[from] = null;
    else this.watchers.delete(player.token);
    this.seats[seat] = player;
    player.pending = null;
    this.dropOffers(from ?? null, seat);
    // Who has to agree changed, so a waiting request is asked again by whoever wants it.
    this.request = null;
  }

  private dropOffers(...seats: (Seat | null)[]): void {
    this.offers = this.offers.filter((offer) => !seats.includes(offer.from) && !seats.includes(offer.to));
  }

  /** Between deals: everyone who picked a seat during the deal takes it, first come first served. */
  private settleSeats(): string | null {
    const waiting = this.everyone()
      .filter((player) => player.pending)
      .sort((a, b) => a.pendingAt - b.pendingAt);
    const notes: string[] = [];
    for (const player of waiting) {
      const seat = player.pending!;
      if (this.seats[seat]) {
        player.pending = null;
        continue;
      }
      this.place(player, seat);
      notes.push(`${player.name} sits ${seat}`);
    }
    return notes.length ? notes.join(", ") : null;
  }

  /**
   * A page that polls instead of holding a stream open asked for its view. That
   * counts as being at the table, so the away clock starts again.
   */
  touch(token: string): void {
    const player = this.playerOf(token);
    if (player && player.links === 0) {
      const wasAway = this.isAway(player);
      player.awaySince = this.clock.now();
      if (wasAway) this.changed();
    }
  }

  /**
   * People at this table right now: a page holds a stream open, or polled or dropped
   * off within the last two minutes. Watchers count too. A deploy waits while any are here.
   */
  presentCount(): number {
    const now = this.clock.now();
    const players = [...SEATS.map((seat) => this.seats[seat]).filter((p): p is Player => !!p), ...this.watchers.values()];
    return players.filter((player) => player.links > 0 || (player.awaySince !== null && now - player.awaySince < 120_000)).length;
  }

  private isAway(player: Player): boolean {
    return player.links === 0 && player.awaySince !== null && this.clock.now() - player.awaySince > 6_000;
  }

  /** A page opened (or closed) its event stream. */
  link(token: string, open: boolean): void {
    const player = this.playerOf(token);
    if (!player) return;
    const wasAway = player.links === 0;
    player.links = Math.max(0, player.links + (open ? 1 : -1));
    const away = player.links === 0;
    if (wasAway === away) return;
    player.awaySince = away ? this.clock.now() : null;
    this.changed();
    // A player whose page closed no longer holds up a request, once they count as away.
    if (away && this.request) {
      this.clock.later(() => {
        if (this.request && !this.recheckRequest()) this.changed();
      }, 6_100);
    }
    // A player who left in their turn gets a grace period, then a robot plays for them.
    this.step();
  }

  act(token: string, action: TableAction): ActResult {
    const seat = this.seatOf(token);
    if (seat === undefined) return { ok: false, error: "unknown player" };
    switch (action.type) {
      case "sit":
        return this.sit(token, action.seat);
      case "swap":
        return this.askSwap(token, action.seat);
      case "swap-answer":
        return this.answerSwap(token, action.seat, action.accept);
      case "leave":
        return this.leave(token);
      default:
        break;
    }
    if (seat === null) return { ok: false, error: "watchers cannot play" };
    switch (action.type) {
      case "practice":
        return this.askPractice(seat, action.deal, action.step);
      case "practice-answer":
        return this.answerRequest(seat, action.accept);
      case "practice-stop":
        return this.askStop(seat);
      default:
        break;
    }
    if (this.practice && (action.type === "next" || action.type === "new" || action.type === "end")) {
      return { ok: false, error: "go back to the rubber first" };
    }
    switch (action.type) {
      case "start":
        if (this.phase !== "lobby") return { ok: false, error: "already started" };
        this.beginRubber();
        return { ok: true };
      case "next":
        if (this.phase !== "result" || !this.rubber || this.rubber.rubberOver) return { ok: false, error: "not now" };
        this.startDeal();
        return { ok: true };
      case "new":
        if (this.phase !== "done") return { ok: false, error: "the rubber is not over" };
        this.seed = randomSeed();
        this.beginRubber();
        return { ok: true };
      case "end":
        if (!this.rubber || this.rubber.rubberOver || this.phase === "lobby") return { ok: false, error: "not now" };
        this.ticket += 1;
        this.request = null;
        this.rubber = abandonRubber(this.rubber);
        const ender = this.seats[seat]!.name;
        this.phase = "done";
        this.settleSeats();
        this.changed(`${ender} ended the rubber`);
        return { ok: true };
      case "call":
        return this.humanCall(seat, action.call);
      case "card":
        return this.humanCard(seat, action.card);
      default:
        return { ok: false, error: "unknown action" };
    }
  }

  /**
   * Move to a seat a robot has. Between deals the move is at once; during a deal the
   * seat is saved and taken when the next deal starts. Picking your own seat again
   * forgets a saved one.
   */
  private sit(token: string, seat: Seat): ActResult {
    if (!SEATS.includes(seat)) return { ok: false, error: "no such seat" };
    const from = this.seatOf(token);
    const player = this.playerOf(token)!;
    if (from === seat) {
      if (player.pending) {
        player.pending = null;
        this.changed(`${player.name} stays ${seat}`);
      }
      return { ok: true };
    }
    if (this.seats[seat]) return { ok: false, error: "that seat is taken" };
    if (!seatsCanMove(this.phase)) {
      const claim = this.claimant(seat);
      if (claim && claim !== player) return { ok: false, error: "someone else picked that seat for the next deal" };
      player.pending = seat;
      player.pendingAt = ++this.picks;
      this.changed(`${player.name} sits ${seat} from the next deal`);
      return { ok: true };
    }
    this.place(player, seat);
    this.changed(`${player.name} sits ${seat}`);
    this.step();
    return { ok: true };
  }

  /** Between deals, ask the player in another seat to change seats. */
  private askSwap(token: string, seat: Seat): ActResult {
    const from = this.seatOf(token);
    if (!from) return { ok: false, error: "not seated" };
    if (!seatsCanMove(this.phase)) return { ok: false, error: "seats change between deals" };
    const other = this.seats[seat];
    if (seat === from || !other) return { ok: false, error: "nobody to change with" };
    this.offers = this.offers.filter((offer) => offer.from !== from);
    this.offers.push({ from, to: seat });
    this.changed(`${this.seats[from]!.name} asks ${other.name} to change seats`);
    return { ok: true };
  }

  /** Accept or turn down a request to change seats; the one who asked can take it back. */
  private answerSwap(token: string, seat: Seat, accept: boolean): ActResult {
    const me = this.seatOf(token);
    if (!me) return { ok: false, error: "not seated" };
    const offer = this.offers.find((entry) => (entry.from === seat && entry.to === me) || (entry.from === me && entry.to === seat));
    if (!offer) return { ok: false, error: "no such request" };
    if (!accept) {
      this.offers = this.offers.filter((entry) => entry !== offer);
      this.changed();
      return { ok: true };
    }
    if (offer.to !== me) return { ok: false, error: "only the other player can accept" };
    if (!seatsCanMove(this.phase)) return { ok: false, error: "seats change between deals" };
    const asker = this.seats[offer.from]!;
    const answerer = this.seats[offer.to]!;
    this.seats[offer.from] = answerer;
    this.seats[offer.to] = asker;
    this.request = null;
    asker.pending = null;
    answerer.pending = null;
    this.dropOffers(offer.from, offer.to);
    this.changed(`${asker.name} and ${answerer.name} changed seats`);
    this.step();
    return { ok: true };
  }

  /** Give the seat back to a robot. The player stays at the table as a watcher. */
  private leave(token: string): ActResult {
    const from = this.seatOf(token);
    if (!from) return { ok: false, error: "not seated" };
    const player = this.seats[from]!;
    this.seats[from] = null;
    player.pending = null;
    this.watchers.set(token, player);
    this.dropOffers(from);
    this.request = null;
    this.changed(`${player.name} left ${from}; a robot plays it`);
    this.step();
    return { ok: true };
  }

  private beginRubber(): void {
    this.rubberNumber += 1;
    this.request = null;
    this.rubber = newRubber(this.seed);
    this.history = [];
    this.score = null;
    this.startDeal();
  }

  private startDeal(): void {
    if (!this.rubber || this.rubber.rubberOver) return;
    this.ticket += 1;
    const seated = this.settleSeats();
    this.offers = [];
    this.request = null;
    this.vulAtDeal = vulnerability(this.rubber);
    this.hands = dealHands(shuffle(createDeck(), this.seed + this.rubber.dealNumber * 997), this.rubber.dealer);
    this.auction = createAuction(this.rubber.dealer);
    this.play = null;
    this.score = null;
    this.whys = emptyWhyLog();
    this.phase = "shuffle";
    this.changed(seated);
    this.wait(this.pacing.shuffleMs, () => {
      this.phase = "bid";
      this.changed();
      this.step();
    });
  }

  private wait(ms: number, fn: () => void): void {
    const ticket = this.ticket;
    this.clock.later(() => {
      if (ticket !== this.ticket) return;
      fn();
    }, ms);
  }

  /** The seat whose player decides now: declarer decides for dummy. */
  private deciderOf(seat: Seat): Seat {
    if (this.play && seat === this.play.dummy) return this.play.contract.declarer;
    return seat;
  }

  /** True when a robot should make this seat's decision now. */
  private robotDecides(seat: Seat): boolean {
    const player = this.seats[seat];
    if (!player) return true;
    return player.awaySince !== null && this.clock.now() - player.awaySince >= this.pacing.graceMs;
  }

  covered(seat: Seat): boolean {
    const player = this.seats[seat];
    return !!player && player.awaySince !== null && this.clock.now() - player.awaySince >= this.pacing.graceMs;
  }

  /** Let a robot act if the turn is a robot's; otherwise wait for the player. */
  private step(): void {
    const turn = this.currentTurn();
    if (!turn) return;
    this.ticket += 1;
    const decider = this.deciderOf(turn);
    if (!this.robotDecides(decider)) {
      const player = this.seats[decider]!;
      if (player.awaySince !== null) {
        // Come back and look again when the grace period runs out.
        const left = this.pacing.graceMs - (this.clock.now() - player.awaySince);
        this.wait(Math.max(0, left) + 5, () => {
          this.changed();
          this.step();
        });
      }
      return;
    }
    if (this.phase === "bid") {
      this.wait(this.pacing.callMs, () => this.robotCall());
      return;
    }
    this.wait(20, () => this.robotCard());
  }

  private currentTurn(): Seat | null {
    if (this.phase === "bid" && this.auction && !this.auction.finished) return turnOf(this.auction);
    if (this.phase === "play" && this.play && !this.play.finished) return this.play.turn;
    return null;
  }

  private robotCall(): void {
    if (this.phase !== "bid" || !this.auction || !this.hands || !this.vulAtDeal) return;
    const seat = turnOf(this.auction);
    let call: Call;
    try {
      call = chooseCall(seat, this.hands[seat], this.auction, this.vulAtDeal);
      if (!isLegalCall(this.auction, call)) call = { type: "pass" };
    } catch {
      call = { type: "pass" };
    }
    // Read from the auction alone, so it tells the other players nothing the call does not.
    this.whys.calls[this.auction.calls.length] = explainCall(seat, call, this.auction);
    this.applyCallNow(call);
  }

  private humanCall(seat: Seat, call: Call): ActResult {
    if (this.phase !== "bid" || !this.auction) return { ok: false, error: "not bidding now" };
    if (turnOf(this.auction) !== seat) return { ok: false, error: "not your turn" };
    if (!isCall(call) || !isLegalCall(this.auction, call)) return { ok: false, error: "illegal call" };
    this.applyCallNow(call);
    return { ok: true };
  }

  private applyCallNow(call: Call): void {
    this.auction = applyCall(this.auction!, call);
    this.changed();
    if (this.auction.finished) this.beginPlay();
    else this.step();
  }

  private beginPlay(): void {
    if (!this.auction || !this.hands || !this.vulAtDeal) return;
    const contract = contractOf(this.auction);
    if (!contract) {
      this.finishDeal(scoreDeal({ contract: null, tricksWonByDeclarer: 0, hands: this.hands, vulnerable: this.vulAtDeal }));
      return;
    }
    this.play = startPlay(contract, this.hands);
    this.phase = "play";
    this.changed();
    this.step();
  }

  private robotCard(): void {
    if (this.phase !== "play" || !this.play) return;
    const position = this.play;
    const started = this.clock.now();
    const robot = this.safeRobotCard(position);
    const rest = Math.max(0, this.pacing.cardMs - (this.clock.now() - started));
    this.wait(rest, () => {
      if (this.phase !== "play" || this.play !== position || !robot) return;
      this.applyCardNow(robot.card, robot.why);
    });
  }

  private safeRobotCard(play: PlayState): { card: Card; why: CardWhy } | null {
    const legal = legalPlays(play);
    if (legal.length === 0) return null;
    try {
      const opening = play.tricks.length === 0 && play.currentTrick.length === 0;
      const hint = opening && this.auction ? leadHint(this.auction, play.openingLeader) : null;
      const bidding = this.auction && this.vulAtDeal ? { auction: this.auction, vul: this.vulAtDeal } : null;
      const analysis = analyseCard(playerView(play), hint, SERVER_SAMPLER, bidding);
      const card = analysis.card;
      if (legal.some((candidate) => sameCard(candidate, card))) {
        return { card, why: cardWhy(play, card, analysis.reason, analysis.closeCall) };
      }
    } catch {
      /* The table must not stop if a robot offers a card it cannot play. */
    }
    const card = legal[0];
    return card ? { card, why: cardWhy(play, card, "rule") } : null;
  }

  private humanCard(seat: Seat, raw: Card): ActResult {
    if (this.phase !== "play" || !this.play) return { ok: false, error: "not playing now" };
    if (this.deciderOf(this.play.turn) !== seat) return { ok: false, error: "not your turn" };
    if (!isCard(raw)) return { ok: false, error: "no such card" };
    const card = this.play.hands[this.play.turn].find((candidate) => sameCard(candidate, raw));
    if (!card || !legalPlays(this.play).some((candidate) => sameCard(candidate, card))) {
      return { ok: false, error: "illegal card" };
    }
    this.applyCardNow(card);
    return { ok: true };
  }

  private applyCardNow(card: Card, why: CardWhy | null = null): void {
    // The reason goes out with the card, never before it.
    if (why) this.whys.cards[playIndex(this.play!)] = why;
    const before = this.play!.tricks.length;
    this.play = applyPlay(this.play!, card);
    if (this.play.tricks.length === before) {
      this.changed();
      this.step();
      return;
    }
    // Leave the full trick on the table for a moment before it is gathered.
    this.phase = "resolve";
    this.ticket += 1;
    this.changed();
    this.wait(this.pacing.trickMs, () => {
      const play = this.play!;
      if (play.finished) {
        this.finishDeal(
          scoreDeal({
            contract: play.contract,
            tricksWonByDeclarer: declarerTrickCount(play),
            hands: this.hands!,
            vulnerable: this.vulAtDeal!,
            partscore: this.practice ? this.practice.record.partscore : this.rubber?.below,
          }),
        );
        return;
      }
      this.phase = "play";
      this.changed();
      this.step();
    });
  }

  private finishDeal(score: DealScore): void {
    if (!this.rubber || !this.auction) return;
    this.ticket += 1;
    if (this.practice) {
      // Practice never reaches the rubber, the score pad or the table's past deals.
      this.score = score;
      this.phase = "result";
      this.changed(this.settleSeats());
      return;
    }
    const before = totals(this.rubber);
    const dealNumber = this.rubber.dealNumber;
    const partscore = { ...this.rubber.below };
    const games = this.rubber.nsGames + this.rubber.ewGames;
    this.rubber = applyDeal(this.rubber, score);
    const after = totals(this.rubber);
    this.score = score;
    this.keepDeal(score.resultText, dealNumber, partscore, before, after);
    this.history.push({
      deal: this.history.length + 1,
      dealer: this.auction.dealer,
      text: score.resultText,
      ns: after.NS - before.NS,
      ew: after.EW - before.EW,
      game: this.rubber.nsGames + this.rubber.ewGames > games,
    });
    this.phase = this.rubber.rubberOver ? "done" : "result";
    this.changed(this.settleSeats());
  }

  /** Keep a finished deal for the table to replay. The game goes on if this fails. */
  private keepDeal(
    result: string,
    dealNumber: number,
    partscore: Record<Side, number>,
    before: Record<Side, number>,
    after: Record<Side, number>,
  ): void {
    if (!this.hands || !this.auction || !this.vulAtDeal) return;
    try {
      const record = buildRecord({
        // The table's seed would reveal the deals still to come, so records carry none.
        seed: 0,
        dealNumber,
        hands: this.hands,
        auction: this.auction,
        play: this.play,
        vulnerable: this.vulAtDeal,
        partscore,
        result,
        before,
        after,
        savedAt: new Date(this.clock.now()),
        whys: { calls: Array.from(this.whys.calls, (why) => why ?? null), cards: Array.from(this.whys.cards, (why) => why ?? null) },
      });
      record.id = `r${this.rubberNumber}d${dealNumber}`;
      record.rubber = this.rubberNumber;
      this.deals = [record, ...this.deals.filter((other) => other.id !== record.id)].slice(0, ARCHIVE_LIMIT);
    } catch {
      /* a deal that cannot be kept is still a finished deal */
    }
  }

  /**
   * The table's past deals, newest first, for anyone at the table. Null while a practice
   * deal is being played, since the original shows every hand of it.
   */
  dealsFor(token: string): DealRecord[] | null {
    if (this.seatOf(token) === undefined) return null;
    if (this.practice && !practiceCanStart(this.phase)) return null;
    return this.deals.map((record) => JSON.parse(JSON.stringify(record)) as DealRecord);
  }

  /** Players in a seat with their page open: the ones who have to agree to a request. */
  private voters(): Seat[] {
    return SEATS.filter((seat) => {
      const player = this.seats[seat];
      return !!player && !this.isAway(player);
    });
  }

  private nameAt(seat: Seat): string {
    return this.seats[seat]?.name ?? seat;
  }

  /** Ask the table to play a past deal again from a call or card. Alone at the table, it starts at once. */
  private askPractice(seat: Seat, id: string, step: number): ActResult {
    if (!practiceCanStart(this.phase)) return { ok: false, error: "a past deal is played again between deals" };
    const record = this.deals.find((entry) => entry.id === id);
    if (!record) return { ok: false, error: "no such deal" };
    if (!Number.isInteger(step) || !canPlayFrom(record, step)) return { ok: false, error: "play cannot start there" };
    if (this.request && this.request.by !== seat) return { ok: false, error: "another request is waiting for an answer" };
    this.request = { kind: "practice", by: seat, deal: record, step, agreed: new Set([seat]) };
    return this.settleRequest(`${this.nameAt(seat)} asks to play rubber ${record.rubber ?? 1} deal ${record.dealNumber} again`);
  }

  /** Stop a practice deal. Once it is finished that is at once; during it the others have to agree. */
  private askStop(seat: Seat): ActResult {
    if (!this.practice) return { ok: false, error: "no practice deal" };
    if (practiceCanStart(this.phase)) {
      this.endPractice(`${this.nameAt(seat)} took the table back to the rubber`);
      return { ok: true };
    }
    if (this.request && this.request.by !== seat) return { ok: false, error: "another request is waiting for an answer" };
    this.request = { kind: "stop", by: seat, agreed: new Set([seat]) };
    return this.settleRequest(`${this.nameAt(seat)} asks to stop the practice deal`);
  }

  /** Agree to the waiting request, or turn it down. The asker can take it back. */
  private answerRequest(seat: Seat, accept: boolean): ActResult {
    const request = this.request;
    if (!request) return { ok: false, error: "no request" };
    if (!accept) {
      this.request = null;
      this.changed(seat === request.by ? `${this.nameAt(seat)} took back the request` : `${this.nameAt(seat)} said not now`);
      return { ok: true };
    }
    if (request.agreed.has(seat)) return { ok: true };
    request.agreed.add(seat);
    return this.settleRequest(`${this.nameAt(seat)} agreed`);
  }

  /** Carry out the request once everyone who has to agree has, otherwise show who is still asked. */
  private settleRequest(notice: string): ActResult {
    if (!this.recheckRequest()) this.changed(notice);
    return { ok: true };
  }

  /** True when the request was carried out. */
  private recheckRequest(): boolean {
    const request = this.request;
    if (!request) return false;
    if (this.voters().some((seat) => !request.agreed.has(seat))) return false;
    this.request = null;
    if (request.kind === "practice") {
      if (!practiceCanStart(this.phase)) return false;
      this.startPractice(request.deal!, request.step!);
    } else {
      if (!this.practice) return false;
      this.endPractice("The table went back to the rubber");
    }
    return true;
  }

  /**
   * Play a past deal again: the same hands, everything before the chosen call or card as
   * it happened, then the players and robots from there. The rubber waits untouched.
   */
  private startPractice(record: DealRecord, step: number): void {
    let position;
    try {
      position = positionAt(record, step);
    } catch {
      return;
    }
    this.ticket += 1;
    const stash: Stash = this.practice?.stash ?? {
      phase: this.phase,
      hands: this.hands,
      auction: this.auction,
      play: this.play,
      score: this.score,
      vulAtDeal: this.vulAtDeal,
      whys: this.whys,
    };
    this.practice = { record, step, stash };
    const seated = this.settleSeats();
    this.offers = [];
    this.request = null;
    this.hands = position.hands;
    this.auction = position.auction;
    this.play = position.play;
    this.score = null;
    this.vulAtDeal = { ...record.vulnerable };
    const calls = Math.min(step, record.calls.length);
    this.whys = {
      calls: (record.whys?.calls ?? []).slice(0, calls),
      cards: (record.whys?.cards ?? []).slice(0, Math.max(0, step - record.calls.length)),
    };
    this.phase = "shuffle";
    const label = `Practice: rubber ${record.rubber ?? 1} deal ${record.dealNumber} again`;
    this.changed(seated ? `${label} · ${seated}` : label);
    this.wait(this.pacing.shuffleMs, () => {
      this.phase = this.play ? "play" : "bid";
      this.changed();
      this.step();
    });
  }

  /** Put the table back exactly as it was before the practice deal. */
  private endPractice(notice: string): void {
    const practice = this.practice;
    if (!practice) return;
    this.ticket += 1;
    const stash = practice.stash;
    this.practice = null;
    this.request = null;
    this.phase = stash.phase;
    this.hands = stash.hands;
    this.auction = stash.auction;
    this.play = stash.play;
    this.score = stash.score;
    this.vulAtDeal = stash.vulAtDeal;
    this.whys = stash.whys;
    const seated = this.settleSeats();
    this.changed(seated ? `${notice} · ${seated}` : notice);
  }

  private requestView(): TableRequest | null {
    const request = this.request;
    if (!request) return null;
    const waiting = this.voters().filter((seat) => !request.agreed.has(seat));
    const deal = request.deal;
    return {
      kind: request.kind,
      by: request.by,
      name: this.nameAt(request.by),
      ...(deal ? { deal: deal.id, rubber: deal.rubber ?? 1, dealNumber: deal.dealNumber, step: request.step, calls: deal.calls.length } : {}),
      waiting,
    };
  }

  /** Which hands a seat may look at now. */
  private openHands(viewer: Seat | null): Set<Seat> {
    if (this.phase === "result" || this.phase === "done") return new Set(SEATS);
    const open = new Set<Seat>();
    if (!viewer) return open;
    open.add(viewer);
    if (this.play && (this.phase === "play" || this.phase === "resolve") && this.play.dummyVisible) open.add(this.play.dummy);
    return open;
  }

  seatInfo(): SeatInfo[] {
    return SEATS.map((seat) => {
      const player = this.seats[seat];
      return {
        seat,
        name: player ? player.name : null,
        away: !!player && this.isAway(player),
        covered: this.covered(seat),
        next: this.claimant(seat)?.name ?? null,
      };
    });
  }

  /** Everything the holder of this seat may see, and nothing more. The token, when given, adds the viewer's saved seat. */
  viewFor(viewer: Seat | null, token?: string): TableView {
    const open = this.openHands(viewer);
    const mask = (hands: Record<Seat, Card[]>): Record<Seat, Card[]> => {
      const out = {} as Record<Seat, Card[]>;
      for (const seat of SEATS) out[seat] = open.has(seat) ? hands[seat].map((card) => ({ ...card })) : blank(hands[seat]);
      return out;
    };
    return {
      id: this.id,
      version: this.version,
      you: viewer,
      phase: this.phase,
      seats: this.seatInfo(),
      rubber: this.rubber ? { ...this.rubber, seed: 0 } : null,
      history: this.history.map((row) => ({ ...row })),
      hands: this.hands ? mask(this.hands) : null,
      auction: this.auction,
      play: this.play ? { ...this.play, hands: mask(this.play.hands) } : null,
      score: this.score,
      vulAtDeal: this.vulAtDeal,
      whys: { calls: Array.from(this.whys.calls, (why) => why ?? null), cards: Array.from(this.whys.cards, (why) => why ?? null) },
      notice: this.notice,
      pending: token ? (this.playerOf(token)?.pending ?? null) : null,
      offers: this.offers.map((offer) => ({ ...offer })),
      deals: this.deals.length,
      practice: this.practice
        ? {
            deal: this.practice.record.id,
            rubber: this.practice.record.rubber ?? 1,
            dealNumber: this.practice.record.dealNumber,
            step: this.practice.step,
            calls: this.practice.record.calls.length,
            original: this.practice.record.result,
          }
        : null,
      request: this.requestView(),
    };
  }
}

function isSeat(value: unknown): value is Seat {
  return typeof value === "string" && (SEATS as readonly string[]).includes(value);
}

function isCall(value: unknown): value is Call {
  if (!value || typeof value !== "object") return false;
  const call = value as Record<string, unknown>;
  if (call.type === "pass" || call.type === "double" || call.type === "redouble") return true;
  return (
    call.type === "bid" &&
    Number.isInteger(call.level) &&
    (call.level as number) >= 1 &&
    (call.level as number) <= 7 &&
    ["C", "D", "H", "S", "NT"].includes(call.strain as string)
  );
}

function isCard(value: unknown): value is Card {
  if (!value || typeof value !== "object") return false;
  const card = value as Record<string, unknown>;
  return ["C", "D", "H", "S"].includes(card.suit as string) && Number.isInteger(card.rank) && (card.rank as number) >= 2 && (card.rank as number) <= 14;
}

/** Check an action that came over the network before the table sees it. */
export function parseAction(raw: unknown): TableAction | null {
  if (!raw || typeof raw !== "object") return null;
  const action = raw as Record<string, unknown>;
  switch (action.type) {
    case "start":
    case "next":
    case "new":
    case "end":
    case "leave":
      return { type: action.type };
    case "sit":
      return isSeat(action.seat) ? { type: "sit", seat: action.seat } : null;
    case "swap":
      return isSeat(action.seat) ? { type: "swap", seat: action.seat } : null;
    case "swap-answer":
      return isSeat(action.seat) && typeof action.accept === "boolean" ? { type: "swap-answer", seat: action.seat, accept: action.accept } : null;
    case "practice-stop":
      return { type: "practice-stop" };
    case "practice":
      return typeof action.deal === "string" && action.deal.length <= 40 && Number.isInteger(action.step) && (action.step as number) >= 0 && (action.step as number) <= 200
        ? { type: "practice", deal: action.deal, step: action.step as number }
        : null;
    case "practice-answer":
      return typeof action.accept === "boolean" ? { type: "practice-answer", accept: action.accept } : null;
    case "call":
      return isCall(action.call) ? { type: "call", call: action.call } : null;
    case "card":
      return isCard(action.card) ? { type: "card", card: { suit: action.card.suit, rank: action.card.rank } } : null;
    default:
      return null;
  }
}

export { isSeat };
