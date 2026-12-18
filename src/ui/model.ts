import type { AuctionState, Card, DealScore, PlayState, RubberState, Seat, Side } from "../engine/types";
import { loadAiSettings, type Advice, type AiSettings, type Explanation } from "./coach";
import type { Lang } from "./i18n";

export type Phase = "intro" | "shuffle" | "bid" | "play" | "resolve" | "result" | "done";

export type GuideTab = "plan" | "trump" | "nt" | "defense" | "habits";

export interface HistoryRow {
  deal: number;
  dealer: Seat;
  text: string;
  ns: number;
  ew: number;
  game: boolean;
}

export interface Model {
  phase: Phase;
  lang: Lang;
  seed: number;
  rubber: RubberState | null;
  hands: Record<Seat, Card[]> | null;
  auction: AuctionState | null;
  play: PlayState | null;
  score: DealScore | null;
  vulAtDeal: Record<Side, boolean> | null;
  history: HistoryRow[];
  selected: string | null;
  sheetOpen: boolean;
  rules: boolean;
  convention: boolean;
  playbook: boolean;
  tutorial: boolean;
  track: "bid" | "play";
  lesson: number;
  pick: string | null;
  storyStep: number;
  guide: GuideTab;
  reviewTrick: number;
  confirmEnd: boolean;
  muted: boolean;
  /** Level picked in the compact bidding box on small screens, before a strain is tapped. */
  bidLevel?: number | null;
  /** Baize's suggestion for the player's current decision, if they asked. */
  advice: Advice | null;
  /** The suggestion is being worked out. */
  coachBusy: boolean;
  /** The AI provider's longer explanation of the suggestion. */
  explanation: Explanation | null;
  /** The coach settings sheet, where the player keeps their own AI key. */
  coachSettings: boolean;
  ai: AiSettings;
  /** Models the provider listed when the key was last checked. */
  aiModels: string[];
  /** Result of the last key check or save, shown on the settings sheet. */
  keyStatus: { tone: "ok" | "error" | "busy"; text: string } | null;
}

function initialLang(): Lang {
  try {
    const saved = localStorage.getItem("baize-lang");
    if (saved === "en" || saved === "zh") return saved;
  } catch {
    /* private mode */
  }
  if (typeof navigator !== "undefined" && navigator.language.toLowerCase().startsWith("zh")) return "zh";
  return "en";
}

export function freshModel(): Model {
  let muted = false;
  try {
    muted = localStorage.getItem("baize-muted") === "1";
  } catch {
    muted = false;
  }
  return {
    phase: "intro",
    lang: initialLang(),
    seed: Math.floor(Math.random() * 1_000_000_000),
    rubber: null,
    hands: null,
    auction: null,
    play: null,
    score: null,
    vulAtDeal: null,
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
    muted,
    bidLevel: null,
    advice: null,
    coachBusy: false,
    explanation: null,
    coachSettings: false,
    ai: loadAiSettings(),
    aiModels: [],
    keyStatus: null,
  };
}
