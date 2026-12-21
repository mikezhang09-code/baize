import { emptyWhyLog, type WhyLog } from "../engine/ai/why";
import type { AuctionState, Card, DealScore, PlayState, RubberState, Seat, Side } from "../engine/types";
import { loadArchive, type DealRecord } from "./archive";
import { loadAiSettings, loadModelList, type Advice, type AiSettings, type Explanation } from "./coach";
import type { Lang } from "./i18n";
import type { LinkStatus, ServerPause, TableLink } from "../online/client";
import type { SeatsPeek, TableView } from "../online/protocol";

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

/** The live table, put aside while a past deal is practised, and put back afterwards. */
export interface TableStash {
  phase: Phase;
  seed: number;
  rubber: RubberState | null;
  history: HistoryRow[];
  hands: Record<Seat, Card[]> | null;
  auction: AuctionState | null;
  play: PlayState | null;
  score: DealScore | null;
  vulAtDeal: Record<Side, boolean> | null;
  reviewTrick: number;
  sheetOpen: boolean;
  whys?: WhyLog;
}

/** A past deal played again from a chosen call or card. It never changes the rubber or the record. */
export interface Practice {
  record: DealRecord;
  step: number;
  stash: TableStash;
}

/** A table shared online. The server holds the deal; the page draws the view it is sent. */
export interface OnlineState {
  link: TableLink;
  /** This page's seat at the table, kept in the browser so a reload takes the seat back. */
  token: string | null;
  view: TableView | null;
  status: LinkStatus;
  name: string;
  error: string | null;
  busy: boolean;
  /** Set while a seat or an action waits for the game server to wake. */
  pause?: ServerPause | null;
  /** The table link was copied a moment ago. */
  copied?: boolean;
  /** Who sits where, read before joining so the page can offer the free seats. */
  peek?: SeatsPeek | null;
  /** The seat picked on the join page. */
  pick?: Seat | null;
  /** The seats sheet is open at the table. */
  seatsOpen?: boolean;
}

/** The "Play with friends" sheet on the first page, before a table exists. */
export interface FriendsForm {
  server: string;
  name: string;
  error: string | null;
  busy: boolean;
  /** Set while making the table waits for the game server to wake. */
  pause?: ServerPause | null;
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
  /** A follow-up question to the coach, as typed so far. */
  coachDraft: string;
  /** The coach settings sheet, where the player keeps their own AI key. */
  coachSettings: boolean;
  ai: AiSettings;
  /** Models the provider listed when the key was last checked, kept in the browser. */
  aiModels: string[];
  /** Result of the last key check or save, shown on the settings sheet. */
  keyStatus: { tone: "ok" | "error" | "busy"; text: string } | null;
  /** Finished deals kept in the browser, newest first. */
  archive: DealRecord[];
  /** The past-deals sheet is open. */
  archiveOpen: boolean;
  /** The past deal being stepped through on that sheet, and how many calls and cards are shown. */
  replay: { id: string; step: number } | null;
  /** A note on the past-deals sheet, such as a file that could not be opened. */
  archiveNote: string | null;
  practice: Practice | null;
  /** Clear all was tapped once on the past-deals sheet. */
  confirmClear?: boolean;
  /** Why each robot made its calls and cards in this deal, for the "Why?" note. */
  whys?: WhyLog;
  /** The robot call ("c3") or card ("p17") whose "Why?" note is open. */
  whyOpen?: string | null;
  /** Set only at a table shared online; the solo game never has it. */
  online?: OnlineState | null;
  friends?: FriendsForm | null;
  /** On the first page: a solo rubber is saved and can be picked up again. */
  resume?: boolean;
  /** On the first page: the online table last sat at, to go back to. */
  lastTable?: TableLink | null;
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
  const ai = loadAiSettings();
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
    coachDraft: "",
    coachSettings: false,
    ai,
    aiModels: loadModelList(ai.provider),
    keyStatus: null,
    archive: loadArchive(),
    archiveOpen: false,
    replay: null,
    archiveNote: null,
    practice: null,
    whys: emptyWhyLog(),
    whyOpen: null,
  };
}
