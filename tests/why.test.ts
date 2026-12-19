import { describe, expect, it } from "vitest";
import { chooseCall } from "../src/engine/ai/bid";
import { evaluate, supportPoints } from "../src/engine/ai/evaluate";
import { chooseCard, chooseCardWithReason, leadHint } from "../src/engine/ai/playCard";
import { analyseCard, chooseCardBySampling } from "../src/engine/ai/sampler";
import { cardWhy, explainCall, type CallDetail, type CardWhy, type WhyLog } from "../src/engine/ai/why";
import { applyCall, createAuction, turnOf, contractOf } from "../src/engine/auction";
import { createDeck, dealHands, shuffle } from "../src/engine/cards";
import { applyPlay, playerView, startPlay } from "../src/engine/play";
import { newRubber } from "../src/engine/rubber";
import type { AuctionState, Card, PlayState, Seat, Suit } from "../src/engine/types";
import { buildRecord, parseRecord } from "../src/ui/archive";
import { dealMarkdown } from "../src/ui/dealRecord";
import { freshModel } from "../src/ui/model";
import { renderApp } from "../src/ui/render";
import { callWhyText, cardWhyText, parseWhyLog } from "../src/ui/why";

const SEATS: Seat[] = ["N", "E", "S", "W"];

function deal(i: number): { hands: Record<Seat, Card[]>; dealer: Seat; vul: Record<"NS" | "EW", boolean> } {
  const dealer = SEATS[i % 4]!;
  return { hands: dealHands(shuffle(createDeck(), 4400 + i * 13), dealer), dealer, vul: { NS: i % 3 === 1, EW: i % 5 === 2 } };
}

/** Bid and play a deal with the robots in every seat, keeping their reasons. */
function robotDeal(i: number, sampled = false): { auction: AuctionState; play: PlayState | null; whys: WhyLog; hands: Record<Seat, Card[]> } {
  const { hands, dealer, vul } = deal(i);
  const whys: WhyLog = { calls: [], cards: [] };
  let auction = createAuction(dealer);
  while (!auction.finished) {
    const seat = turnOf(auction);
    const call = chooseCall(seat, hands[seat], auction, vul);
    whys.calls.push(explainCall(seat, call, auction));
    auction = applyCall(auction, call);
  }
  const contract = contractOf(auction);
  if (!contract) return { auction, play: null, whys, hands };
  let play = startPlay(contract, hands);
  const hint = leadHint(auction, play.openingLeader);
  const options = { endgameTricks: 6, worlds: 4, maxNodes: 400_000, candidates: 40, playReads: 10 };
  while (!play.finished) {
    const first = play.tricks.length === 0 && play.currentTrick.length === 0;
    const view = playerView(play);
    const choice = sampled
      ? analyseCard(view, first ? hint : null, options, { auction, vul })
      : { ...chooseCardWithReason(view, first ? hint : null), closeCall: false };
    whys.cards.push(cardWhy(play, choice.card, choice.reason, choice.closeCall));
    play = applyPlay(play, choice.card);
  }
  return { auction, play, whys, hands };
}

describe("robot reasons", () => {
  it("never change the card the robots choose", () => {
    for (let i = 0; i < 150; i++) {
      const { hands, dealer, vul } = deal(i);
      let auction = createAuction(dealer);
      while (!auction.finished) {
        const seat = turnOf(auction);
        auction = applyCall(auction, chooseCall(seat, hands[seat], auction, vul));
      }
      const contract = contractOf(auction);
      if (!contract) continue;
      let play = startPlay(contract, hands);
      const hint = leadHint(auction, play.openingLeader);
      while (!play.finished) {
        const first = play.tricks.length === 0 && play.currentTrick.length === 0;
        const view = playerView(play);
        const plain = chooseCard(view, first ? hint : null);
        expect(chooseCardWithReason(view, first ? hint : null).card).toEqual(plain);
        play = applyPlay(play, plain);
      }
    }
  });

  it("leave the sampled choice as it was", () => {
    const options = { endgameTricks: 6, worlds: 4, maxNodes: 400_000, candidates: 40, playReads: 10 };
    for (let i = 0; i < 12; i++) {
      const { auction, play } = robotDeal(i, true);
      if (!play) continue;
      const contract = play.contract;
      const { hands, vul } = deal(i);
      let replay = startPlay(contract, hands);
      const hint = leadHint(auction, replay.openingLeader);
      while (!replay.finished) {
        const first = replay.tricks.length === 0 && replay.currentTrick.length === 0;
        const view = playerView(replay);
        const card = chooseCardBySampling(view, first ? hint : null, options, { auction, vul });
        expect(analyseCard(view, first ? hint : null, options, { auction, vul }).card).toEqual(card);
        replay = applyPlay(replay, card);
      }
    }
  });

  it("give every robot call and card a reason, in both languages", () => {
    for (let i = 0; i < 120; i++) {
      const { whys } = robotDeal(i, i < 10);
      for (const why of [...whys.calls, ...whys.cards]) {
        expect(why).not.toBeNull();
        for (const lang of ["en", "zh"] as const) {
          const text = why!.kind === "call" ? callWhyText(lang, why!) : cardWhyText(lang, why as CardWhy);
          expect(text.length).toBeGreaterThan(5);
          expect(text).not.toMatch(/undefined|null|NaN/);
        }
      }
    }
  });

  it("describe a call by the auction alone", () => {
    const auction = createAuction("N");
    const opened = applyCall(auction, { type: "bid", level: 1, strain: "H" });
    const raise = explainCall("S", { type: "bid", level: 2, strain: "H" }, applyCall(opened, { type: "pass" }));
    expect(raise.detail).toBe("raise-simple");
    expect(callWhyText("en", raise)).toBe("Supports partner’s hearts. A single raise: 6–9 points counting shortness, three or more trumps.");
    const open = explainCall("N", { type: "bid", level: 1, strain: "S" }, auction);
    expect(callWhyText("en", open)).toContain("Five or more spades");
    const minor = applyCall(applyCall(auction, { type: "bid", level: 1, strain: "D" }), { type: "pass" });
    const limit = explainCall("S", { type: "bid", level: 3, strain: "D" }, minor);
    expect(limit.detail).toBe("minor-limit");
    expect(callWhyText("en", limit)).toContain("10–12 points, five or more diamonds");
    expect(explainCall("S", { type: "bid", level: 5, strain: "D" }, minor).detail).toBe("minor-game");
    expect(explainCall("S", { type: "bid", level: 3, strain: "NT" }, minor).detail).toBe("resp-3nt");
    // With the opponents in, the first-answer ranges no longer apply.
    const over = applyCall(opened, { type: "bid", level: 1, strain: "S" });
    expect(explainCall("S", { type: "bid", level: 2, strain: "H" }, over).detail).toBeNull();
  });
});

/** What each range in the note promises, checked against the robots' real hands. */
const PROMISES: Partial<Record<CallDetail, (hcp: number, len: Record<Suit, number>, balanced: boolean, support: number) => boolean>> = {
  "open-one": (hcp) => hcp >= 10 && hcp <= 21,
  "nt-pass": (hcp, len) => hcp <= 7 && len.H < 5 && len.S < 5,
  "nt-stayman": (hcp, len) => hcp >= 8 && (len.H >= 4 || len.S >= 4),
  "nt-invite": (hcp) => hcp >= 8 && hcp <= 9,
  "nt-game": (hcp) => hcp >= 10,
  "nt-quantitative": (hcp) => hcp >= 16 && hcp <= 17,
  "nt-slam": (hcp) => hcp >= 18,
  "2nt-pass": (hcp) => hcp <= 3,
  "2nt-game": (hcp) => hcp >= 4,
  "2nt-quantitative": (hcp) => hcp >= 11 && hcp <= 12,
  "2nt-slam": (hcp) => hcp >= 13,
  "2c-notrump": (hcp, _len, balanced) => hcp >= 8 && balanced,
  "raise-simple": (_hcp, _len, _bal, support) => support >= 6 && support <= 9,
  "raise-invite": (_hcp, _len, _bal, support) => support >= 10 && support <= 12,
  "raise-game": (_hcp, _len, _bal, support) => support >= 13,
  "minor-raise": (hcp) => hcp >= 6 && hcp <= 9,
  "minor-limit": (hcp, len) => hcp >= 10 && hcp <= 12 && (len.C >= 5 || len.D >= 5) && len.H < 4 && len.S < 4,
  "minor-game": (hcp, len) => hcp >= 13 && (len.C >= 5 || len.D >= 5),
  "resp-3nt": (hcp, len) => hcp >= 13 && (len.C >= 5 || len.D >= 5),
  "suit-pass": (hcp) => hcp <= 5,
  "new-suit-one": (hcp) => hcp >= 6,
  "new-suit-two": (hcp) => hcp >= 10,
  "resp-1nt": (hcp) => hcp >= 6 && hcp <= 12,
  "resp-2nt": (hcp, _len, balanced) => hcp >= 13 && balanced,
  "preempt-raise": (_hcp, _len, _bal, support) => support >= 8,
  "preempt-game": (_hcp, _len, _bal, support) => support >= 16,
  "preempt-3nt": (hcp, _len, balanced) => hcp >= 16 && balanced,
};

describe("call ranges in the note", () => {
  it("match the hands the robots actually hold", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 4000; i++) {
      const { hands, dealer, vul } = deal(i);
      let auction = createAuction(dealer);
      while (!auction.finished) {
        const seat = turnOf(auction);
        const call = chooseCall(seat, hands[seat], auction, vul);
        const why = explainCall(seat, call, auction);
        const promise = why.detail ? PROMISES[why.detail] : undefined;
        if (promise) {
          const ev = evaluate(hands[seat]);
          const opened = auction.calls.find((entry) => entry.call.type === "bid")?.call;
          const suit = opened?.type === "bid" && opened.strain !== "NT" ? opened.strain : "S";
          const ok = promise(ev.hcp, ev.len, ev.balanced, supportPoints(ev, suit));
          if (!ok) throw new Error(`${why.detail} broken by ${ev.hcp} points ${JSON.stringify(ev.len)} on deal ${i}`);
          seen.add(why.detail!);
        }
        if (why.detail === "ace-answer") {
          const aces = hands[seat].filter((card) => card.rank === 14).length;
          expect(why.aces === aces || (why.aces === 0 && aces === 4)).toBe(true);
        }
        auction = applyCall(auction, call);
      }
    }
    expect(seen.size).toBeGreaterThan(15);
  });
});

describe("reasons stay safe to show every player", () => {
  it("never show that a card was the only one, or what declarer's closed hand holds", () => {
    for (let i = 0; i < 200; i++) {
      const { play, whys } = robotDeal(i);
      if (!play) continue;
      play.tricks.forEach((trick, t) => {
        trick.cards.forEach((played, n) => {
          const why = whys.cards[t * 4 + n]!;
          if (t < 12) expect(why.reason).not.toBe("forced");
          if (played.seat === play.dummy) {
            expect(["lead-toward", "cross-to-winners", "ruff-short-hand", "trumps-drop"]).not.toContain(why.reason);
          }
        });
      });
    }
  });

  it("hold no cards at all", () => {
    const { whys } = robotDeal(3);
    expect(JSON.stringify(whys)).not.toContain("rank");
  });
});

describe("reasons outside the table", () => {
  it("travel with an archived deal and into the Markdown download", () => {
    const { auction, play, whys, hands } = robotDeal(5);
    const record = buildRecord({
      seed: 4400,
      dealNumber: 1,
      hands,
      auction,
      play,
      vulnerable: { NS: false, EW: false },
      partscore: { NS: 0, EW: 0 },
      result: "test",
      before: { NS: 0, EW: 0 },
      after: { NS: 0, EW: 0 },
      whys,
    });
    const back = parseRecord(JSON.parse(JSON.stringify(record)));
    expect(back?.whys?.calls.length).toBe(auction.calls.length);
    // A record whose reasons are damaged keeps its deal and loses only the reasons.
    const damaged = parseRecord({ ...JSON.parse(JSON.stringify(record)), whys: "nonsense" });
    expect(damaged).not.toBeNull();
    expect(damaged!.whys).toBeUndefined();
    expect(parseWhyLog({ calls: [{ kind: "call" }], cards: [{ kind: "card", reason: "made-up", role: "lead" }] })).toEqual({ calls: [null], cards: [null] });

    const text = dealMarkdown({ seed: 1, dealNumber: 1, hands, auction, play, score: null, vulnerable: null, whys });
    expect(text).toContain("(why: ");
    if (play) expect(text).toContain("## Why the robots played each card");
  });

  it("open as a note when a robot's call is tapped", () => {
    const { hands, dealer } = deal(1);
    const model = freshModel();
    let auction = createAuction(dealer);
    const whys: WhyLog = { calls: [], cards: [] };
    while (turnOf(auction) !== "S") {
      const seat = turnOf(auction);
      const call = chooseCall(seat, hands[seat], auction, { NS: false, EW: false });
      whys.calls.push(explainCall(seat, call, auction));
      auction = applyCall(auction, call);
    }
    Object.assign(model, { phase: "bid", rubber: newRubber(1), hands, auction, whys, vulAtDeal: { NS: false, EW: false } });
    let html = renderApp(model);
    if (auction.calls.length) {
      expect(html).toContain('data-action="why" data-why="c0"');
      model.whyOpen = "c0";
      html = renderApp(model);
      expect(html).toContain('class="why-note"');
      expect(html).toContain(callWhyText("en", whys.calls[0]!));
    }
  });
});
