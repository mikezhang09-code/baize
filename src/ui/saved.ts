import { SEATS, type RubberState } from "../engine/types";
import type { HistoryRow } from "./model";

const KEY = "baize-rubber";

export interface SavedRubber {
  seed: number;
  rubber: RubberState;
  history: HistoryRow[];
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function defaultStore(): Store | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** Keep the rubber in progress so a reload or a closed tab does not lose the score. */
export function saveRubber(saved: SavedRubber, store: Store | null = defaultStore()): void {
  if (!store) return;
  try {
    if (saved.rubber.rubberOver) store.removeItem(KEY);
    else store.setItem(KEY, JSON.stringify(saved));
  } catch {
    /* storage full or blocked: playing on is more important than saving */
  }
}

export function clearRubber(store: Store | null = defaultStore()): void {
  try {
    store?.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

/** The rubber saved by an earlier visit, or null when there is none or it is unreadable. */
export function loadRubber(store: Store | null = defaultStore()): SavedRubber | null {
  if (!store) return null;
  let raw: string | null;
  try {
    raw = store.getItem(KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as Partial<SavedRubber>;
    if (!isRubber(data.rubber) || !Number.isFinite(data.seed) || !Array.isArray(data.history)) return null;
    if (data.rubber.rubberOver) return null;
    return { seed: data.seed as number, rubber: data.rubber, history: data.history.filter(isRow) };
  } catch {
    return null;
  }
}

function isPair(value: unknown): boolean {
  const pair = value as Record<string, unknown> | null;
  return !!pair && Number.isFinite(pair.NS) && Number.isFinite(pair.EW);
}

function isRubber(value: unknown): value is RubberState {
  const r = value as Partial<RubberState> | null;
  return (
    !!r &&
    Number.isFinite(r.seed) &&
    SEATS.includes(r.dealer as never) &&
    Number.isInteger(r.nsGames) &&
    Number.isInteger(r.ewGames) &&
    Number.isInteger(r.dealNumber) &&
    (r.dealNumber as number) >= 1 &&
    isPair(r.above) &&
    isPair(r.below) &&
    isPair(r.banked) &&
    typeof r.rubberOver === "boolean"
  );
}

function isRow(value: unknown): value is HistoryRow {
  const row = value as Partial<HistoryRow> | null;
  return !!row && Number.isFinite(row.deal) && typeof row.text === "string" && Number.isFinite(row.ns) && Number.isFinite(row.ew);
}
