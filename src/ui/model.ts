import type { AuctionState, Card, DealScore, PlayState, RubberState, Seat, Side } from "../engine/types";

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
  guide: GuideTab;
  confirmEnd: boolean;
  muted: boolean;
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
    guide: "plan",
    confirmEnd: false,
    muted,
  };
}
