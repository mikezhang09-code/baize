import { SEATS } from "./types";
import { sideOf } from "./cards";
import { formatContract } from "./auction";
import type { Card, Contract, DealScore, HonorAward, Seat, Side, Strain } from "./types";

const HONOR_RANKS = new Set([14, 13, 12, 11, 10]);

export function emptySides(): Record<Side, number> {
  return { NS: 0, EW: 0 };
}

function trickUnit(strain: Strain): number {
  if (strain === "C" || strain === "D") return 20;
  return 30;
}

/** Below-the-line score for exactly the tricks that were contracted, before overtricks. */
export function contractedTrickScore(contract: Contract): number {
  const unit = trickUnit(contract.strain);
  const raw =
    contract.strain === "NT"
      ? 40 + unit * (contract.level - 1)
      : unit * contract.level;
  return raw * contract.multiplier;
}

/**
 * Modern (post-1987) doubled undertrick penalties, used in rubber and duplicate.
 * Not vulnerable: 100, then 200, 200, then 300 each.
 * Vulnerable: 200, then 300 each.
 * Redoubled penalties are twice the doubled amount.
 */
export function undertrickPenalty(down: number, doubled: 1 | 2 | 4, vulnerable: boolean): number {
  if (down <= 0) return 0;
  if (doubled === 1) return down * (vulnerable ? 100 : 50);
  let total = 0;
  for (let trick = 1; trick <= down; trick++) {
    if (!vulnerable) total += trick === 1 ? 100 : trick <= 3 ? 200 : 300;
    else total += trick === 1 ? 200 : 300;
  }
  return doubled === 4 ? total * 2 : total;
}

export function overtrickScore(
  count: number,
  strain: Strain,
  multiplier: 1 | 2 | 4,
  vulnerable: boolean,
): number {
  if (count <= 0) return 0;
  if (multiplier === 1) return count * trickUnit(strain);
  const each = multiplier === 2 ? (vulnerable ? 200 : 100) : vulnerable ? 400 : 200;
  return count * each;
}

export function slamBonus(level: number, vulnerable: boolean): number {
  if (level >= 7) return vulnerable ? 1500 : 1000;
  if (level === 6) return vulnerable ? 750 : 500;
  return 0;
}

/**
 * Rubber honors: four trump honors in one hand 100, five 150,
 * or all four aces in one hand at notrump 150. Split honors do not count.
 */
export function honorAward(hands: Record<Seat, Card[]>, contract: Contract): HonorAward | null {
  let fourTrump: HonorAward | null = null;
  for (const seat of SEATS) {
    const hand = hands[seat];
    if (contract.strain === "NT") {
      const aces = hand.filter((card) => card.rank === 14).length;
      if (aces === 4) {
        return { side: sideOf(seat), points: 150, reason: "four aces in one hand" };
      }
      continue;
    }
    const held = hand.filter(
      (card) => card.suit === contract.strain && HONOR_RANKS.has(card.rank),
    ).length;
    if (held === 5) {
      return { side: sideOf(seat), points: 150, reason: "five trump honors in one hand" };
    }
    if (held === 4) fourTrump = { side: sideOf(seat), points: 100, reason: "four trump honors in one hand" };
  }
  return fourTrump;
}

export function resultText(contract: Contract | null, tricks: number): string {
  if (!contract) return "Passed out";
  const need = contract.level + 6;
  const name = `${formatContract(contract)} by ${contract.declarer}`;
  if (tricks >= need) {
    const extra = tricks - need;
    return extra === 0 ? `${name}, made ${tricks}` : `${name}, made ${tricks} (+${extra})`;
  }
  return `${name}, down ${need - tricks}`;
}

export function scoreContract(options: {
  contract: Contract | null;
  tricksWonByDeclarer: number;
  vulnerable: Record<Side, boolean>;
  honors?: HonorAward | null;
  /** Partscore already below the line, used only to flag a completed game. */
  partscore?: Record<Side, number>;
}): DealScore {
  const below = emptySides();
  const above = emptySides();
  const honors = options.honors ?? null;
  if (!options.contract) {
    return {
      contract: null,
      tricksWonByDeclarer: 0,
      made: false,
      below,
      above,
      honors: null,
      resultText: "Passed out",
      completesGame: false,
      declaringSide: null,
    };
  }

  const contract = options.contract;
  const side = sideOf(contract.declarer);
  const defenders: Side = side === "NS" ? "EW" : "NS";
  const need = contract.level + 6;
  const tricks = options.tricksWonByDeclarer;
  const made = tricks >= need;
  const vul = options.vulnerable[side];

  if (made) {
    below[side] = contractedTrickScore(contract);
    const over = tricks - need;
    above[side] += overtrickScore(over, contract.strain, contract.multiplier, vul);
    if (contract.multiplier === 2) above[side] += 50;
    if (contract.multiplier === 4) above[side] += 100;
    above[side] += slamBonus(contract.level, vul);
  } else {
    above[defenders] += undertrickPenalty(need - tricks, contract.multiplier, vul);
  }

  if (honors) above[honors.side] += honors.points;

  const prior = options.partscore?.[side] ?? 0;
  const completesGame = made && prior + below[side] >= 100;

  return {
    contract,
    tricksWonByDeclarer: tricks,
    made,
    below,
    above,
    honors,
    resultText: resultText(contract, tricks),
    completesGame,
    declaringSide: side,
  };
}

export function scoreDeal(options: {
  contract: Contract | null;
  tricksWonByDeclarer: number;
  hands: Record<Seat, Card[]>;
  vulnerable: Record<Side, boolean>;
  partscore?: Record<Side, number>;
}): DealScore {
  const honors = options.contract ? honorAward(options.hands, options.contract) : null;
  return scoreContract({ ...options, honors });
}
