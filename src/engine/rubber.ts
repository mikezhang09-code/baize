import { leftOf, mulberry32 } from "./cards";
import { SEATS, type DealScore, type RubberState, type Seat, type Side } from "./types";

export function emptyPair(): Record<Side, number> {
  return { NS: 0, EW: 0 };
}

export function newRubber(seed: number): RubberState {
  const rng = mulberry32(seed);
  const dealer = SEATS[Math.floor(rng() * 4)]!;
  return {
    seed,
    dealer,
    nsGames: 0,
    ewGames: 0,
    above: emptyPair(),
    below: emptyPair(),
    banked: emptyPair(),
    dealNumber: 1,
    rubberOver: false,
    abandoned: false,
    winner: null,
  };
}

export function vulnerability(rubber: RubberState): Record<Side, boolean> {
  return { NS: rubber.nsGames > 0, EW: rubber.ewGames > 0 };
}

export function totals(rubber: RubberState): Record<Side, number> {
  return {
    NS: rubber.above.NS + rubber.below.NS + rubber.banked.NS,
    EW: rubber.above.EW + rubber.below.EW + rubber.banked.EW,
  };
}

function add(a: Record<Side, number>, b: Record<Side, number>): Record<Side, number> {
  return { NS: a.NS + b.NS, EW: a.EW + b.EW };
}

function decideWinner(score: Record<Side, number>): Side | null {
  if (score.NS === score.EW) return null;
  return score.NS > score.EW ? "NS" : "EW";
}

/**
 * Enter one deal on the pad. A game is won at 100 below the line.
 * The line freezes both sides' current trick scores (they still count) and
 * the next deal starts a fresh partscore. Two games end the rubber:
 * 700 if the opponents never scored a game, otherwise 500.
 */
export function applyDeal(rubber: RubberState, score: DealScore): RubberState {
  if (rubber.rubberOver) throw new Error("rubber is already over");
  const above = add(rubber.above, score.above);
  let below = add(rubber.below, score.below);
  let banked = { ...rubber.banked };
  let nsGames = rubber.nsGames;
  let ewGames = rubber.ewGames;

  if (below.NS >= 100 || below.EW >= 100) {
    if (below.NS >= 100) nsGames += 1;
    if (below.EW >= 100) ewGames += 1;
    banked = add(banked, below);
    below = emptyPair();
  }

  let rubberOver = false;
  let winner: Side | null = null;
  if (nsGames >= 2 || ewGames >= 2) {
    rubberOver = true;
    const champion: Side = nsGames >= 2 ? "NS" : "EW";
    const opponentGames = champion === "NS" ? ewGames : nsGames;
    above[champion] += opponentGames === 0 ? 700 : 500;
    const score = {
      NS: above.NS + below.NS + banked.NS,
      EW: above.EW + below.EW + banked.EW,
    };
    // Two games earn the rubber bonus. The side with more points wins the rubber,
    // which can differ if the other side has collected large penalties.
    winner = score.NS === score.EW ? null : score.NS > score.EW ? "NS" : "EW";
  }

  return {
    ...rubber,
    dealer: leftOf(rubber.dealer) as Seat,
    above,
    below,
    banked,
    nsGames,
    ewGames,
    dealNumber: rubber.dealNumber + 1,
    rubberOver,
    abandoned: false,
    winner,
  };
}

/**
 * Unfinished-rubber settlement from the 1993 rubber laws, not the 700/500
 * bonus for a rubber that was played to the end.
 * Only one side has a game: that side scores 300.
 * Only one side has a partscore in the open game: that side scores 100.
 * If both sides share a game, or both have a partscore, that bonus is skipped.
 */
export function abandonRubber(rubber: RubberState): RubberState {
  if (rubber.rubberOver) return rubber;
  const above = { ...rubber.above };
  if (rubber.nsGames > 0 && rubber.ewGames === 0) above.NS += 300;
  if (rubber.ewGames > 0 && rubber.nsGames === 0) above.EW += 300;
  if (rubber.below.NS > 0 && rubber.below.EW === 0) above.NS += 100;
  if (rubber.below.EW > 0 && rubber.below.NS === 0) above.EW += 100;
  const next = { ...rubber, above, rubberOver: true, abandoned: true };
  return { ...next, winner: decideWinner(totals(next)) };
}
