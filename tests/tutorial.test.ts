import { describe, expect, it } from "vitest";
import { parseCards } from "../src/engine/cards";
import { applyPlay, startPlay } from "../src/engine/play";
import { copy } from "../src/ui/i18n";
import type { Model } from "../src/ui/model";
import { renderApp } from "../src/ui/render";
import { LESSONS, lessonHands, tutorialOverlay } from "../src/ui/tutorial";
import { PLAY_LESSONS } from "../src/ui/playLessons";
import type { Card, Seat } from "../src/engine/types";

function points(cards: Card[]): number {
  const value: Record<number, number> = { 14: 4, 13: 3, 12: 2, 11: 1 };
  return cards.reduce((sum, card) => sum + (value[card.rank] ?? 0), 0);
}

describe("bidding lessons", () => {
  it("shows a real 13-card hand, with the point count it claims, and one right answer", () => {
    const lists = [LESSONS, PLAY_LESSONS];
    for (const lesson of lists.flat()) {
      for (const text of lessonHands(lesson)) {
        const cards = parseCards(text);
        expect(cards).toHaveLength(13);
        expect(new Set(cards.map((card) => `${card.suit}${card.rank}`)).size).toBe(13);
      }
      if (lesson.kind === "quiz") {
        expect(points(parseCards(lesson.hands[0]!.cards))).toBe(lesson.points);
        expect(lesson.choices.filter((choice) => choice.correct)).toHaveLength(1);
      }
    }
  });
});

describe("lesson pages", () => {
  it("turns pages inside a lesson and jumps a whole lesson with the other pair of buttons", () => {
    const first = tutorialOverlay({ ...modelForPlay(false), lang: "zh", lesson: 0, storyStep: 0 });
    expect(first).toContain('data-action="page-prev" disabled');
    expect(first).toContain('data-action="page-next"');
    expect(first).not.toContain('data-action="page-next" disabled');
    expect(first).toContain('data-action="lesson-prev" disabled');
    expect(first).toContain("下一页");
    expect(first).toContain("下一课");

    const middle = tutorialOverlay({ ...modelForPlay(false), lang: "zh", lesson: 0, storyStep: 1 });
    expect(middle).not.toContain('data-action="page-prev" disabled');
    expect(middle).not.toContain('data-action="page-next" disabled');

    const quiz = LESSONS.findIndex((lesson) => lesson.kind === "quiz");
    const onePage = tutorialOverlay({ ...modelForPlay(false), lang: "zh", lesson: quiz, storyStep: 0 });
    expect(onePage).toContain('data-action="page-prev" disabled');
    expect(onePage).toContain('data-action="page-next" disabled');

    const last = tutorialOverlay({ ...modelForPlay(false), lang: "zh", lesson: LESSONS.length - 1, storyStep: 0 });
    expect(last).toContain('data-action="lesson-next" disabled');
  });
});
describe("partnership lessons", () => {
  it("shows both hands, with no card shared between them", () => {
    const partnered = [...LESSONS, ...PLAY_LESSONS].filter(
      (lesson) => lesson.kind === "story" && lesson.steps.some((step) => (step.hands?.length ?? 0) >= 2),
    );
    expect(partnered.length).toBeGreaterThanOrEqual(4);
    for (const lesson of partnered) {
      if (lesson.kind !== "story") continue;
      for (const step of lesson.steps) {
        const full = (step.hands ?? []).filter((hand) => !hand.sample);
        if (full.length < 2) continue;
        const cards = full.flatMap((hand) => parseCards(hand.cards));
        expect(new Set(cards.map((card) => `${card.suit}${card.rank}`)).size).toBe(cards.length);
        for (const hand of full) expect(parseCards(hand.cards)).toHaveLength(13);
      }
    }
  });
});
describe("language copy", () => {
  it("has the same entries in English and Chinese", () => {
    expect(Object.keys(copy("en")).sort()).toEqual(Object.keys(copy("zh")).sort());
  });
});

function hand(code: string): Card[] {
  return parseCards(code);
}

function modelForPlay(turnAfterWest: boolean): Model {
  const hands: Record<Seat, Card[]> = {
    N: hand("AS"),
    E: hand("KS"),
    S: hand("QS"),
    W: hand("JS"),
  };
  let play = startPlay({ level: 1, strain: "S", declarer: "S", multiplier: 1 }, hands);
  if (turnAfterWest) play = applyPlay(play, hands.W[0]!);
  return {
    phase: "play",
    lang: "en",
    seed: 1,
    rubber: {
      seed: 1,
      dealer: "N",
      nsGames: 0,
      ewGames: 0,
      above: { NS: 0, EW: 0 },
      below: { NS: 0, EW: 0 },
      banked: { NS: 0, EW: 0 },
      dealNumber: 1,
      rubberOver: false,
      abandoned: false,
      winner: null,
    },
    hands,
    auction: { dealer: "N", calls: [], finished: true, passedOut: false },
    play,
    score: null,
    vulAtDeal: { NS: false, EW: false },
    history: [],
    selected: null,
    sheetOpen: false,
    rules: false,
    convention: false,
    playbook: false,
    tutorial: false,
    track: "bid",
    lesson: 0,
    pick: null,
    storyStep: 0,
    guide: "plan",
    reviewTrick: 0,
    confirmEnd: false,
    muted: true,
    advice: null,
    coachBusy: false,
    explanation: null,
    coachDraft: "",
    coachSettings: false,
    ai: { provider: "gemini", keys: {}, models: {}, baseUrl: "", relay: "" },
    aiModels: [],
    keyStatus: null,
    archive: [],
    archiveOpen: false,
    replay: null,
    archiveNote: null,
    practice: null,
  };
}

describe("playing the cards", () => {
  it("keeps South’s cards in front and puts the clickable dummy across the table", () => {
    const html = renderApp(modelForPlay(true));
    const rail = html.slice(html.indexOf('class="rail'));
    const north = html.slice(html.indexOf('class="seat north'), html.indexOf('class="seat west'));
    expect(rail).not.toContain('data-action="card"');
    expect(rail).toContain(">Q<");
    expect(north).toContain("roomy");
    expect(north).toContain('data-action="card"');
    expect(north).toContain('data-key="S14"');
  });

  it("shows a later trick, not only the first one, after the deal", () => {
    const base = modelForPlay(false);
    base.phase = "result";
    base.lang = "zh";
    base.sheetOpen = false;
    base.hands = {
      N: [{ suit: "S", rank: 14 }],
      E: [{ suit: "H", rank: 14 }],
      S: [{ suit: "D", rank: 14 }, { suit: "C", rank: 2 }],
      W: [{ suit: "C", rank: 14 }],
    };
    base.play = {
      ...base.play!,
      tricks: [
        {
          winner: "N",
          cards: [
            { seat: "S", card: { suit: "D", rank: 14 } },
            { seat: "W", card: { suit: "C", rank: 14 } },
            { seat: "N", card: { suit: "S", rank: 14 } },
            { seat: "E", card: { suit: "H", rank: 14 } },
          ],
        },
        {
          winner: "S",
          cards: [
            { seat: "S", card: { suit: "C", rank: 2 } },
            { seat: "W", card: { suit: "D", rank: 2 } },
            { seat: "N", card: { suit: "H", rank: 2 } },
            { seat: "E", card: { suit: "S", rank: 2 } },
          ],
        },
      ],
    };
    base.reviewTrick = 1;
    const html = renderApp(base);
    const center = html.slice(html.indexOf('class="center"'), html.indexOf('class="review-bar"'));
    const rail = html.slice(html.indexOf('class="rail'));
    expect(center).toContain('aria-label="2 ♣"');
    expect(center).not.toContain('aria-label="A ♦"');
    expect(rail).not.toContain('aria-label="A ♦"');
    expect(html).toContain("第 2 墩 / 2");
    expect(html).toContain("上一墩");
  });

  it("does not offer South’s cards while another player is on lead", () => {
    const html = renderApp(modelForPlay(false));
    const rail = html.slice(html.indexOf('class="rail'));
    expect(rail).not.toContain('data-action="card"');
  });
});
