import {
  bidHistory,
  bidIndex,
  gameLevel,
  isGameLevel,
  isLegalCall,
  legalCalls,
  type BidEntry,
} from "../auction";
import { partnerOf, sideOf } from "../cards";
import type { AuctionState, Call, Card, Seat, Strain, Suit } from "../types";
import { evaluate, suitHonors, supportPoints, type HandEval } from "./evaluate";

const PASS: Call = { type: "pass" };

/** Switches for each bidding improvement, so each can be measured on its own. */
export const BID_RULES = {
  /** Read our auction as uncontested only when our side opened, not after an overcall. */
  ownAuctionOnly: true,
  /** After we open and respond, keep bidding naturally when the opponents come in. */
  competitiveContinuation: true,
  /** Responder's SAYC ranges for the second bid hold over interference too. */
  rangesOverInterference: true,
  /** Reopen in the pass-out seat after their one-level opening and two passes. */
  balancing: true,
  /** Responder doubles an overcall to show the unbid major; opener answers it. */
  negativeDouble: true,
  /** Bid 6NT over 1NT or 2NT with the combined points, or invite with 4NT. */
  notrumpSlams: true,
  /** Open a shapely 10–11 when points plus the two longest suits reach 20. */
  ruleOf20: true,
  /** With a major fit and slam values, ask for aces with 4NT and bid six unless two are missing. */
  blackwood: true,
  /** Double for takeout with three cards in their suit, given 13+ and four cards in an unbid major. */
  lightTakeout: true,
  /** Over interference, opener's 2NT still shows 18–19; a minimum that cannot bid 1NT passes. */
  notrumpRanges: true,
  /** Don't read partner's bid as a jump when their bid only pushed it up a level. */
  pushedBids: true,
  /**
   * Never pass partner's 1♣ or 1♦ with 10+ points and five or more cards in the suit:
   * a limit raise to three with 10–12, game with 13+ (3NT with guards, else five).
   */
  minorSupport: true,
};

function bid(level: number, strain: Strain): Call {
  return { type: "bid", level, strain };
}

function cheapest(strain: Strain, auction: AuctionState, minLevel = 1): Call | null {
  return (
    legalCalls(auction).find(
      (call) => call.type === "bid" && call.strain === strain && call.level >= minLevel,
    ) ?? null
  );
}

function exact(level: number, strain: Strain, auction: AuctionState): Call | null {
  const call = bid(level, strain);
  return isLegalCall(auction, call) ? call : null;
}

function orPass(call: Call | null): Call {
  return call ?? PASS;
}

const RANK_OF: Record<Suit, number> = { C: 0, D: 1, H: 2, S: 3 };
const ALL_SUITS: Suit[] = ["S", "H", "D", "C"];

function isMajor(strain: Strain): boolean {
  return strain === "H" || strain === "S";
}

/** A guard in a suit for notrump: A, Kx, Qxx or Jxxx. */
function stopper(ev: HandEval, suit: Suit): boolean {
  const ranks = ev.ranks[suit];
  const n = ev.len[suit];
  return ranks.includes(14) || (ranks.includes(13) && n >= 2) || (ranks.includes(12) && n >= 3) || (ranks.includes(11) && n >= 4);
}

/** Suits nobody on our side has bid, which need a guard before we play notrump. */
function unbidSuits(ours: BidEntry[]): Suit[] {
  const bid = new Set(ours.map((entry) => entry.strain));
  return ALL_SUITS.filter((suit) => !bid.has(suit));
}

/** A new suit at the two level ranking above opener's first suit: SAYC wants 17+ for it. */
function isReverse(open: Strain, call: Call | null): boolean {
  return (
    !!call &&
    call.type === "bid" &&
    call.level === 2 &&
    open !== "NT" &&
    call.strain !== "NT" &&
    call.strain !== open &&
    RANK_OF[call.strain as Suit] > RANK_OF[open as Suit]
  );
}

/** Game for responder once both hands are known to hold enough: a major fit, a long major of our own, else 3NT. */
function responderGame(ev: HandEval, auction: AuctionState, fit: Suit | null, own: Suit): Call | null {
  if (fit && isMajor(fit)) return exact(4, fit, auction);
  if (isMajor(own) && ev.len[own] >= 6) return exact(4, own, auction);
  return exact(3, "NT", auction) ?? (fit ? exact(gameLevel(fit), fit, auction) : null);
}

/**
 * Game in the agreed strain. A balanced hand bids 3NT rather than five of a minor.
 * Returns null when that exact call is no longer available, so the auction cannot
 * be pushed to a slam by accident.
 */
function gameBid(ev: HandEval, strain: Strain, auction: AuctionState): Call | null {
  if ((strain === "C" || strain === "D") && ev.balanced) {
    return exact(3, "NT", auction) ?? exact(gameLevel(strain), strain, auction);
  }
  return exact(gameLevel(strain), strain, auction);
}

function hasSideMajor(ev: HandEval, suit: Suit): boolean {
  const majors: Suit[] = ["S", "H"];
  return majors.some((major) => major !== suit && ev.len[major] >= 4);
}

function openingSuit(ev: HandEval): Suit {
  const majors = (["S", "H"] as Suit[]).filter((suit) => ev.len[suit] >= 5);
  if (majors.length > 0) {
    majors.sort((a, b) => ev.len[b] - ev.len[a] || (a === "S" ? -1 : 1));
    return majors[0]!;
  }
  if (ev.len.D > ev.len.C) return "D";
  if (ev.len.C > ev.len.D) return "C";
  // 4–4 minors: diamonds. 3–3 minors: clubs.
  return ev.len.D >= 4 ? "D" : "C";
}

function SUITS_BY_LENGTH(ev: HandEval): number[] {
  return ALL_SUITS.map((suit) => ev.len[suit]).sort((a, b) => b - a);
}

function opening(ev: HandEval, vulnerable: boolean): Call {
  const balancedNoFiveMajor =
    ev.balanced && ev.len.S < 5 && ev.len.H < 5;
  if (balancedNoFiveMajor && ev.hcp >= 15 && ev.hcp <= 17) return bid(1, "NT");
  if (balancedNoFiveMajor && ev.hcp >= 20 && ev.hcp <= 21) return bid(2, "NT");
  if (ev.hcp >= 22) return bid(2, "C");
  // 2♣ is the strong opening, so six clubs never make a weak two. Seven clubs may still preempt at three.
  const long = (["S", "H", "D", "C"] as Suit[]).filter(
    (suit) => ev.len[suit] >= (suit === "C" ? 7 : 6),
  );
  long.sort((a, b) => ev.len[b] - ev.len[a] || (a < b ? 1 : -1));
  const preemptSuit = long[0];
  if (preemptSuit && ev.hcp < 12 && (!vulnerable || ev.hcp >= 7)) {
    const honors = suitHonors(ev, preemptSuit);
    if (ev.len[preemptSuit] >= 7 && ev.hcp >= 5 && ev.hcp <= 10 && !hasSideMajor(ev, preemptSuit)) {
      return bid(3, preemptSuit);
    }
    if (
      ev.len[preemptSuit] === 6 &&
      ev.hcp >= 6 &&
      ev.hcp <= 10 &&
      honors >= 2 &&
      !hasSideMajor(ev, preemptSuit)
    ) {
      return bid(2, preemptSuit);
    }
  }
  const lengths = SUITS_BY_LENGTH(ev);
  const ruleOf20 = BID_RULES.ruleOf20 && ev.hcp >= 10 && ev.hcp + lengths[0]! + lengths[1]! >= 20;
  if (ev.hcp < 12 && !ruleOf20) return PASS;
  return bid(1, openingSuit(ev));
}

function respondToSuit(ev: HandEval, open: BidEntry, auction: AuctionState): Call {
  const suit = open.strain as Suit;
  if (open.level >= 2 && open.strain !== "C") {
    // Weak two or a preempt. Raise with support, otherwise stay out.
    // Never climb past game: partner's preempt is not a slam invitation.
    if (isGameLevel(open.level, open.strain)) return PASS;
    if (open.strain !== "NT" && ev.len[suit] >= 3) {
      const points = supportPoints(ev, suit);
      if (points >= 16) return orPass(exact(gameLevel(suit), suit, auction));
      if (points >= 8) return orPass(exact(open.level + 1, suit, auction));
    }
    if (ev.balanced && ev.hcp >= 16 && open.level === 2) return orPass(exact(3, "NT", auction));
    return PASS;
  }
  if (open.strain === "NT") return PASS;

  const support = ev.len[suit];
  if ((suit === "H" || suit === "S") && support >= 3) {
    const points = supportPoints(ev, suit);
    if (points < 6) return PASS;
    if (points <= 9) return orPass(exact(2, suit, auction));
    if (points <= 12) return orPass(exact(3, suit, auction) ?? exact(4, suit, auction));
    // Opposite an opening bid, 19 support points with four trumps is enough to look for slam.
    if (BID_RULES.blackwood && support >= 4 && points >= 20 && ev.hcp >= 17) return orPass(exact(4, "NT", auction));
    return orPass(exact(gameLevel(suit), suit, auction));
  }
  if ((suit === "C" || suit === "D") && support >= 5 && ev.hcp >= 6 && ev.hcp <= 9 && !fourCardMajor(ev)) {
    return orPass(exact(2, suit, auction));
  }

  const major = cheapestNewMajor(ev, auction);
  if (major && ev.hcp >= 6) return major;

  if (ev.hcp >= 6 && ev.hcp <= 9 && !major) return orPass(exact(1, "NT", auction));
  if (ev.hcp >= 13 && ev.balanced && !major) return orPass(exact(2, "NT", auction) ?? exact(3, "NT", auction));
  if (ev.hcp >= 10) {
    const second = cheapestLongSuit(ev, auction, open.strain);
    if (second) return second;
  }
  if (ev.hcp >= 6 && ev.hcp <= 12 && ev.balanced) return orPass(exact(1, "NT", auction));
  if (BID_RULES.minorSupport && (suit === "C" || suit === "D") && support >= 5 && ev.hcp >= 10) {
    // A long minor and nothing else to show. 10–12 makes a limit raise; 13+ bids game.
    if (ev.hcp <= 12) return orPass(exact(3, suit, auction));
    const guarded = ALL_SUITS.filter((other) => other !== suit).every((other) => stopper(ev, other));
    return orPass((guarded ? exact(3, "NT", auction) : null) ?? exact(gameLevel(suit), suit, auction));
  }
  return PASS;
}

function fourCardMajor(ev: HandEval): boolean {
  return ev.len.H >= 4 || ev.len.S >= 4;
}

/** Four-card majors up the line. With 5–5, bid spades. Hearts is preferred when equal length. */
function cheapestNewMajor(ev: HandEval, auction: AuctionState): Call | null {
  const hearts = ev.len.H;
  const spades = ev.len.S;
  if (spades >= 5 && spades >= hearts) {
    const call = exact(1, "S", auction);
    if (call) return call;
  }
  if (hearts >= 4) {
    const call = exact(1, "H", auction);
    if (call) return call;
  }
  if (spades >= 4) return exact(1, "S", auction);
  return null;
}

function cheapestLongSuit(ev: HandEval, auction: AuctionState, avoid: Strain): Call | null {
  const suits = (["S", "H", "D", "C"] as Suit[])
    .filter((suit) => suit !== avoid && ev.len[suit] >= 4)
    .sort((a, b) => ev.len[b] - ev.len[a]);
  for (const suit of suits) {
    const call = cheapest(suit, auction);
    if (call && call.type === "bid" && call.level <= 2) return call;
  }
  return null;
}

function respondToOneNotrump(ev: HandEval, auction: AuctionState): Call {
  const fiveHearts = ev.len.H >= 5 && ev.len.H >= ev.len.S;
  const fiveSpades = ev.len.S >= 5 && ev.len.S > ev.len.H;
  const fourOther = (fiveHearts && ev.len.S >= 4) || (fiveSpades && ev.len.H >= 4);
  const staymanShape = fourOther && ev.hcp >= 8 && ev.len.H < 6 && ev.len.S < 6;
  if ((fiveHearts || fiveSpades) && !staymanShape) {
    return orPass(exact(2, fiveHearts ? "D" : "H", auction));
  }
  if (BID_RULES.notrumpSlams && ev.len.H < 4 && ev.len.S < 4) {
    // 15–17 opposite: 33 between the hands is a small slam.
    if (ev.hcp >= 18) return orPass(exact(6, "NT", auction));
    if (ev.hcp >= 16 && ev.balanced) return orPass(exact(4, "NT", auction));
  }
  if ((ev.len.H >= 4 || ev.len.S >= 4) && ev.hcp >= 8) return orPass(exact(2, "C", auction));
  if (ev.hcp >= 10) return orPass(exact(3, "NT", auction));
  if (ev.hcp >= 8) return orPass(exact(2, "NT", auction));
  return PASS;
}

function respondToTwoNotrump(ev: HandEval, auction: AuctionState): Call {
  if (ev.len.H >= 6) return orPass(exact(4, "H", auction) ?? exact(3, "H", auction));
  if (ev.len.S >= 6) return orPass(exact(4, "S", auction) ?? exact(3, "S", auction));
  if (BID_RULES.notrumpSlams && ev.balanced) {
    // 20–21 opposite.
    if (ev.hcp >= 13) return orPass(exact(6, "NT", auction));
    if (ev.hcp >= 11 && ev.hcp <= 12) return orPass(exact(4, "NT", auction));
  }
  if (ev.hcp >= 4) return orPass(exact(3, "NT", auction));
  return PASS;
}

function respondToStrongClub(ev: HandEval, auction: AuctionState): Call {
  if (ev.hcp < 8) return orPass(exact(2, "D", auction) ?? cheapest("D", auction));
  const suit = (["S", "H", "D", "C"] as Suit[]).find((candidate) => ev.len[candidate] >= 5);
  if (suit && ev.hcp >= 8) return orPass(cheapest(suit, auction));
  if (ev.balanced && ev.hcp >= 8) return orPass(exact(2, "NT", auction));
  return orPass(exact(2, "D", auction));
}

function firstResponse(ev: HandEval, open: BidEntry, auction: AuctionState): Call {
  // A game bid is to play. 2♣ is strong, not a club preempt, so it is not included.
  if (open.strain !== "C" && isGameLevel(open.level, open.strain)) return PASS;
  if (open.level === 2 && open.strain === "C") return respondToStrongClub(ev, auction);
  if (open.level === 2 && open.strain === "NT") return respondToTwoNotrump(ev, auction);
  if (open.level === 1 && open.strain === "NT") return respondToOneNotrump(ev, auction);
  return respondToSuit(ev, open, auction);
}

function openerRebid(ev: HandEval, open: BidEntry, response: BidEntry, auction: AuctionState): Call {
  if (open.level === 1 && open.strain === "NT") {
    if (response.level === 2 && response.strain === "C") {
      if (ev.len.H >= 4) return orPass(exact(2, "H", auction));
      if (ev.len.S >= 4) return orPass(exact(2, "S", auction));
      return orPass(exact(2, "D", auction));
    }
    if (response.level === 2 && response.strain === "D") return orPass(exact(2, "H", auction));
    if (response.level === 2 && response.strain === "H") return orPass(exact(2, "S", auction));
    if (response.level === 2 && response.strain === "NT") {
      return ev.hcp >= 16 ? orPass(exact(3, "NT", auction)) : PASS;
    }
    if (response.level === 4 && response.strain === "NT") {
      return ev.hcp >= 16 ? orPass(exact(6, "NT", auction)) : PASS;
    }
    return PASS;
  }

  if (open.level === 2 && open.strain === "C") {
    const positive = !(response.level === 2 && response.strain === "D");
    if (BID_RULES.notrumpSlams && positive && ev.hcp >= 25) {
      // A positive response shows 8 or more: 33 between the hands.
      const fit = response.strain !== "NT" && ev.len[response.strain as Suit] >= 3 ? response.strain : null;
      return orPass(exact(6, fit ?? "NT", auction));
    }
    if (ev.balanced && ev.hcp <= 24) return orPass(exact(2, "NT", auction) ?? exact(3, "NT", auction));
    if (ev.balanced) return orPass(exact(3, "NT", auction));
    const suit = openingSuit(ev);
    return orPass(cheapest(suit, auction));
  }

  if (open.level === 2 && open.strain === "NT") {
    if (response.level === 4 && response.strain === "NT" && ev.hcp >= 21) return orPass(exact(6, "NT", auction));
    return PASS;
  }

  // 1m/1M – 2NT shows a balanced 13–15 with no fit. Bid the game.
  if (response.level === 2 && response.strain === "NT" && open.level === 1 && open.strain !== "NT") {
    const own = open.strain;
    if ((own === "H" || own === "S") && ev.len[own] >= 6) return orPass(exact(4, own, auction));
    return orPass(exact(3, "NT", auction));
  }

  // 1m–3NT: responder has 13+ with long support and a guard everywhere. Nothing to add.
  if (BID_RULES.minorSupport && response.level === 3 && response.strain === "NT" && open.level === 1) return PASS;

  // Partner raised our suit.
  if (response.strain === open.strain && response.strain !== "NT") {
    const raisedSimple = response.level === open.level + 1;
    const limit = response.level === open.level + 2 && !isGameLevel(response.level, response.strain);
    if (isGameLevel(response.level, response.strain)) {
      // Slam only in the agreed strain, and only at exactly six.
      if (BID_RULES.blackwood && isMajor(open.strain) && response.level === 4 && ev.hcp >= 19) {
        return orPass(exact(4, "NT", auction));
      }
      if (ev.hcp >= 20 && response.level < 6) return orPass(exact(6, open.strain, auction));
      return PASS;
    }
    if (limit) return ev.hcp >= 14 ? orPass(gameBid(ev, open.strain, auction)) : PASS;
    if (raisedSimple) {
      if ((open.strain === "C" || open.strain === "D") && ev.balanced && ev.hcp >= 18) {
        return orPass(exact(3, "NT", auction));
      }
      if (ev.hcp >= 18) return orPass(gameBid(ev, open.strain, auction));
      if (ev.hcp >= 16) return orPass(exact(response.level + 1, open.strain, auction));
      return PASS;
    }
  }

  if (response.level === 1 && response.strain === "NT") {
    if (ev.hcp >= 18 && ev.balanced) return orPass(exact(2, "NT", auction) ?? exact(3, "NT", auction));
    const own = open.strain as Suit;
    if (open.strain !== "NT" && ev.len[own] >= 6) {
      // With a six-card suit: 2 of the suit is a minimum, 3 invites with 16–18, and 19+ bids game.
      const major = own === "H" || own === "S";
      if (ev.hcp >= 19) return orPass(major ? exact(4, own, auction) : exact(3, "NT", auction));
      if (ev.hcp >= 16) return orPass(exact(3, own, auction) ?? cheapest(own, auction));
      return orPass(cheapest(own, auction));
    }
    if (open.strain !== "NT" && !ev.balanced) {
      const second = ALL_SUITS.find((suit) => suit !== open.strain && ev.len[suit] >= 4);
      const call = second ? cheapest(second, auction) : null;
      if (call && call.type === "bid" && call.level === 2 && (!isReverse(open.strain, call) || ev.hcp >= 17)) return call;
    }
    return PASS;
  }

  if (response.strain !== "NT" && response.strain !== open.strain) {
    const shown = response.strain as Suit;
    if (ev.len[shown] >= 4) {
      // A two-over-one shows about 10 points, not a force to game by itself.
      if (response.level >= 2) {
        // A two-over-one promises about 10. Game in a major needs 15; five of a minor needs a real extra.
        const needed = isMajor(shown) ? 15 : 18;
        return ev.hcp >= needed ? orPass(gameBid(ev, shown, auction)) : orPass(exact(3, shown, auction));
      }
      if (ev.hcp >= 18) return orPass(gameBid(ev, shown, auction));
      if (ev.hcp >= 16) return orPass(exact(3, shown, auction));
      return orPass(exact(2, shown, auction));
    }
  }

  if (ev.hcp >= 18 && ev.balanced && response.level === 1) {
    return orPass(exact(2, "NT", auction));
  }
  if (open.strain !== "NT" && ev.len[open.strain as Suit] >= 6) {
    // 16–18 with a six-card suit jumps to three; a minimum rebids it at the cheapest level.
    if (ev.hcp >= 16 && response.level === 1) {
      const jump = exact(3, open.strain, auction);
      if (jump) return jump;
    }
    return orPass(cheapest(open.strain, auction));
  }
  const second = ALL_SUITS.find((suit) => suit !== open.strain && ev.len[suit] >= 4);
  if (second && ev.hcp >= 12) {
    const call = cheapest(second, auction);
    const balancedMinimum = ev.balanced && ev.hcp <= 14 && response.level === 1 && call?.type === "bid" && call.level >= 2;
    const reverseTooWeak = isReverse(open.strain, call) && ev.hcp < 17;
    if (call && call.type === "bid" && call.level <= 2 && !balancedMinimum && !reverseTooWeak) return call;
  }
  // An unbalanced minimum with nothing else to show rebids a five-card suit.
  if (!ev.balanced && open.strain !== "NT" && ev.len[open.strain as Suit] >= 5) {
    const again = cheapest(open.strain, auction);
    if (again && again.type === "bid" && again.level <= 2) return again;
  }
  if (response.level === 1) {
    // 1NT is always there unless they bid: then a minimum passes, since 2NT shows 18–19.
    return orPass(exact(1, "NT", auction) ?? (BID_RULES.notrumpRanges ? null : exact(2, "NT", auction)));
  }
  // A two-over-one is forcing: never pass it.
  if (ev.balanced) return orPass(exact(2, "NT", auction) ?? exact(3, "NT", auction));
  return orPass(cheapest(open.strain, auction));
}

function responderRebid(ev: HandEval, ours: BidEntry[], auction: AuctionState): Call {
  const open = ours[0]!;
  const response = ours[1]!;
  const rebid = ours[2]!;

  if (open.level === 1 && open.strain === "NT" && response.level === 2 && response.strain === "C") {
    if (BID_RULES.notrumpSlams && ev.hcp >= 16) {
      const fit = (rebid.strain === "H" || rebid.strain === "S") && ev.len[rebid.strain as Suit] >= 4 ? (rebid.strain as Suit) : null;
      if (fit && ev.hcp >= 17) return orPass(exact(6, fit, auction));
      if (!fit) return orPass(ev.hcp >= 18 ? exact(6, "NT", auction) : exact(4, "NT", auction));
    }
    if (rebid.strain === "D") {
      if (ev.len.H >= 5 && ev.len.H >= ev.len.S) {
        return ev.hcp >= 10 ? orPass(exact(4, "H", auction)) : orPass(exact(3, "H", auction));
      }
      if (ev.len.S >= 5) {
        return ev.hcp >= 10 ? orPass(exact(4, "S", auction)) : orPass(exact(3, "S", auction));
      }
    }
    if (rebid.strain === "H" && ev.len.H >= 4) {
      return ev.hcp >= 10 ? orPass(exact(4, "H", auction)) : orPass(exact(3, "H", auction));
    }
    if (rebid.strain === "S" && ev.len.S >= 4) {
      return ev.hcp >= 10 ? orPass(exact(4, "S", auction)) : orPass(exact(3, "S", auction));
    }
    if (ev.hcp >= 10) return orPass(exact(3, "NT", auction));
    if (ev.hcp >= 8) return orPass(exact(2, "NT", auction));
    return PASS;
  }

  const transferred =
    open.level === 1 && open.strain === "NT" && response.level === 2 &&
    ((response.strain === "D" && rebid.strain === "H") || (response.strain === "H" && rebid.strain === "S"));
  if (transferred) {
    // Five cards: let opener choose with 2NT or 3NT. Six cards: the major is the trump suit.
    const major = rebid.strain as Suit;
    const six = ev.len[major] >= 6;
    if (ev.hcp >= 10) return orPass(six ? exact(4, major, auction) : exact(3, "NT", auction));
    if (ev.hcp >= 8) return orPass(six ? exact(3, major, auction) : exact(2, "NT", auction));
    return PASS;
  }

  if (open.level === 2 && open.strain === "C" && !isGameLevel(rebid.level, rebid.strain)) {
    // 2♣ forces to game unless opener rebid 2NT (22–24).
    if (rebid.strain === "NT") {
      if (BID_RULES.notrumpSlams && ev.hcp >= 10) return orPass(exact(6, "NT", auction));
      return ev.hcp >= 3 ? orPass(exact(3, "NT", auction)) : PASS;
    }
    const suit = rebid.strain as Suit;
    if (ev.len[suit] >= 3) return orPass(exact(gameLevel(suit), suit, auction));
    return orPass(exact(3, "NT", auction) ?? exact(gameLevel(suit), suit, auction));
  }

  if (open.level === 1 && open.strain !== "NT") {
    const call = responderSecondSuitAuction(ev, ours, auction);
    if (call) return call;
  }

  if (rebid.level === 2 && rebid.strain === "NT") {
    // After a two-over-one, 2NT shows a minimum, so game needs 12. After 1NT, 18–19 needs 8.
    const need = response.level >= 2 ? 12 : response.strain === "NT" ? 8 : 6;
    const own = response.strain;
    if (own !== "NT" && isMajor(own) && ev.len[own as Suit] >= 6 && ev.hcp >= need) return orPass(exact(4, own, auction));
    return ev.hcp >= need ? orPass(exact(3, "NT", auction)) : PASS;
  }
  if (rebid.level === 3 && rebid.strain === "NT") return PASS;

  // 1M–1NT–3M invites game: accept with a good 1NT response.
  if (response.level === 1 && response.strain === "NT" && rebid.level === 3 && rebid.strain === open.strain && open.strain !== "NT") {
    const suit = open.strain as Suit;
    if (suit === "H" || suit === "S") {
      return ev.hcp >= 9 || (ev.hcp >= 7 && ev.len[suit] >= 3) ? orPass(exact(4, suit, auction)) : PASS;
    }
    return ev.hcp >= 9 && ev.balanced ? orPass(exact(3, "NT", auction)) : PASS;
  }

  if (rebid.strain === response.strain && response.strain !== "NT") {
    if (isGameLevel(rebid.level, rebid.strain)) return PASS;
    // A raise to three invites. A raise to two is only a minimum.
    const invited = rebid.level >= 3;
    if (invited ? ev.hcp >= 10 : ev.hcp >= 13) {
      return orPass(exact(gameLevel(rebid.strain), rebid.strain, auction));
    }
    return PASS;
  }

  if (rebid.strain !== "NT" && rebid.strain !== open.strain && rebid.strain !== response.strain) {
    const first = open.strain === "NT" ? null : (open.strain as Suit);
    const second = rebid.strain as Suit;
    if (ev.len[second] >= 4 && ev.hcp >= 12) {
      if (second === "H" || second === "S") {
        return ev.hcp >= 13 ? orPass(exact(4, second, auction)) : orPass(exact(3, second, auction));
      }
      if (ev.balanced) return orPass(exact(3, "NT", auction));
      return ev.hcp >= 16 ? orPass(exact(5, second, auction)) : orPass(exact(3, second, auction));
    }
    if (first && ev.len[first] >= ev.len[second]) return orPass(cheapest(first, auction));
    return PASS;
  }

  if (isGameLevel(rebid.level, rebid.strain)) return PASS;
  return PASS;
}

/**
 * Responder's second bid after a one-level suit opening, following SAYC ranges:
 * 6–10 signs off, 11–12 invites, 13+ bids game. Returns null to fall back to the older rules.
 */
function responderSecondSuitAuction(ev: HandEval, ours: BidEntry[], auction: AuctionState): Call | null {
  const open = ours[0]!;
  const response = ours[1]!;
  const rebid = ours[2]!;
  if (
    BID_RULES.blackwood && rebid.level === 4 && rebid.strain === response.strain && isMajor(rebid.strain) && ev.hcp >= 13
  ) {
    // Opener jumped to game in our major with 19–20: slam values opposite 13.
    return orPass(exact(4, "NT", auction));
  }
  if (isGameLevel(rebid.level, rebid.strain)) return PASS;
  const opened = open.strain as Suit;
  // These ranges hold only when the opponents stayed out. A rebid over their bid is
  // competition, not an invitation, so the older, cautious rules decide it.
  if (!BID_RULES.rangesOverInterference && bidHistory(auction).some((entry) => sideOf(entry.seat) !== sideOf(response.seat))) {
    return null;
  }

  // Partner re-raised after our single raise (1♥–2♥–3♥): accept with the top of the raise.
  if (response.strain === open.strain && response.level === open.level + 1) {
    if (isMajor(opened) && rebid.strain !== "NT") {
      return supportPoints(ev, opened) >= 9 ? orPass(exact(gameLevel(opened), opened, auction)) : rebid.strain === open.strain ? PASS : orPass(exact(3, opened, auction));
    }
    return null;
  }
  if (response.strain === "NT") return null;
  const own = response.strain as Suit;
  const twoOverOne = response.level >= 2;

  // Opener raised our suit.
  if (rebid.strain === own) {
    if (rebid.level >= 3 && !twoOverOne) {
      // A jump raise shows 16–18: game with 8 or more.
      return ev.hcp >= 8 ? orPass(gameBid(ev, own, auction)) : PASS;
    }
    if (isMajor(own)) {
      if (ev.hcp >= (twoOverOne ? 12 : 13)) return orPass(exact(4, own, auction));
      if (!twoOverOne && ev.hcp >= 11) return orPass(exact(3, own, auction));
      return PASS;
    }
    // A minor fit: 3NT needs values and guards in the unbid suits. Five of a minor needs much more.
    const guarded = unbidSuits(ours).every((suit) => stopper(ev, suit));
    if (ev.hcp >= 15 && !ev.balanced && ev.len[own] >= 5) return orPass(exact(5, own, auction));
    if (ev.hcp >= (twoOverOne ? 12 : 13) && guarded) return orPass(exact(3, "NT", auction));
    if (!twoOverOne && ev.hcp >= 11 && guarded) return orPass(exact(2, "NT", auction));
    return PASS;
  }

  // Strong rebids by opener (a reverse or a jump shift) force us to bid again.
  const reverse = isReverse(opened, { type: "bid", level: rebid.level, strain: rebid.strain });
  const jumpShift =
    rebid.strain !== "NT" && rebid.strain !== open.strain &&
    rebid.level >= 2 && bidIndex(rebid.level - 1, rebid.strain) > bidIndex(response.level, response.strain);
  const strong = reverse || jumpShift;
  const gameAt = strong ? 8 : 13;

  // 1NT (12–14), or opener rebid the opening suit.
  if ((rebid.strain === "NT" && rebid.level === 1) || rebid.strain === open.strain) {
    const jumped = rebid.strain === open.strain && rebid.level === 3;
    const fit = rebid.strain === open.strain && isMajor(opened) && ev.len[opened] >= (jumped ? 2 : 3) ? opened : null;
    const game = jumped ? 8 : gameAt;
    if (ev.hcp >= game) return orPass(responderGame(ev, auction, fit, own));
    if (jumped) return PASS;
    if (ev.hcp >= 11) {
      if (fit) return orPass(exact(3, fit, auction));
      if (ev.len[own] >= 6) return orPass(exact(3, own, auction));
      return orPass(exact(2, "NT", auction));
    }
    if (ev.len[own] >= 6 && !twoOverOne) {
      const again = cheapest(own, auction);
      if (again && again.type === "bid" && again.level <= 2) return again;
    }
    return PASS;
  }

  if (rebid.strain === "NT") return null;
  // Opener showed a second suit.
  const second = rebid.strain as Suit;
  const fitSecond = ev.len[second] >= 4 ? second : null;
  const majorFit = fitSecond && isMajor(fitSecond) ? fitSecond : null;
  if (ev.hcp >= gameAt) {
    if (majorFit) return orPass(exact(4, majorFit, auction));
    if (isMajor(opened) && ev.len[opened] >= 3) return orPass(exact(4, opened, auction));
    return orPass(responderGame(ev, auction, null, own));
  }
  if (ev.hcp >= 11 && !strong) {
    if (majorFit) return orPass(exact(3, majorFit, auction));
    if (isMajor(opened) && ev.len[opened] >= 3) return orPass(exact(3, opened, auction));
    if (ev.len[own] >= 6) return orPass(exact(3, own, auction));
    return orPass(exact(2, "NT", auction) ?? exact(3, "NT", auction));
  }
  // Weak: raise a major cheaply, rebid a six-card suit, give preference, or pass.
  if (majorFit) {
    const raise = cheapest(majorFit, auction);
    if (raise && raise.type === "bid" && raise.level <= 2) return raise;
  }
  if (ev.len[own] >= 6) {
    const again = cheapest(own, auction);
    if (again && again.type === "bid" && again.level <= 2) return again;
  }
  if (ev.len[opened] >= ev.len[second] && ev.len[opened] >= 2) {
    const preference = cheapest(opened, auction);
    if (preference && preference.type === "bid" && preference.level <= (strong ? 3 : 2)) return preference;
  }
  if (strong) return orPass(cheapest("NT", auction));
  if (fitSecond) return PASS;
  const nt = exact(1, "NT", auction);
  return nt ?? PASS;
}

function openerThird(ev: HandEval, ours: BidEntry[], auction: AuctionState): Call {
  const open = ours[0]!;
  const response = ours[1]!;
  const rebid = ours[2]!;
  const last = ours[3]!;
  const notrumpOpener = open.level === 1 && open.strain === "NT";
  const transfer =
    notrumpOpener && response.level === 2 && (response.strain === "D" || response.strain === "H") &&
    rebid.strain === (response.strain === "D" ? "H" : "S")
      ? (rebid.strain as Suit)
      : null;
  // 1NT–transfer–2M–3NT or 2NT: responder has five. Play the major with three-card support.
  if (transfer && last.strain === "NT") {
    const fit = ev.len[transfer] >= 3;
    if (last.level === 3) return fit ? orPass(exact(4, transfer, auction)) : PASS;
    if (ev.hcp >= 16) return orPass(fit ? exact(4, transfer, auction) : exact(3, "NT", auction));
    return fit ? orPass(exact(3, transfer, auction)) : PASS;
  }
  if (BID_RULES.notrumpSlams && notrumpOpener && last.level === 4 && last.strain === "NT") {
    return ev.hcp >= 16 ? orPass(exact(6, "NT", auction)) : PASS;
  }
  if (BID_RULES.blackwood && open.level === 2 && open.strain === "C" && ev.hcp >= 27 && last.strain === rebid.strain && last.strain !== "NT") {
    // 2♣, partner raised our suit, perhaps on very little: with 27 and a fit, ask if there is room.
    return orPass(exact(4, "NT", auction) ?? exact(6, last.strain, auction));
  }
  if (BID_RULES.notrumpSlams && open.level === 2 && open.strain === "C" && ev.hcp >= 25 && last.strain === "NT" && last.level === 3) {
    return orPass(exact(6, "NT", auction));
  }
  if (isGameLevel(last.level, last.strain)) return PASS;
  const accept = notrumpOpener ? 16 : 14;
  // Invites: 1NT–2♣–2♥–3♥, or 1♦–1♠–2♠–3♠.
  if (last.strain === rebid.strain && last.level === rebid.level + 1 && last.strain !== "NT") {
    const suit = last.strain as Suit;
    const accepts = ev.len[suit] >= 3 || !notrumpOpener ? ev.hcp >= accept : ev.hcp >= 17;
    return accepts ? orPass(gameBid(ev, suit, auction)) : PASS;
  }
  // Responder raised the opening suit to three or invited in a long suit of their own.
  if (!notrumpOpener && last.level === 3 && last.strain !== "NT" && (last.strain === open.strain || last.strain === response.strain)) {
    const suit = last.strain as Suit;
    if (ev.hcp < accept) return PASS;
    if (suit === open.strain || ev.len[suit] >= 2) return orPass(gameBid(ev, suit, auction));
    return orPass(exact(3, "NT", auction));
  }
  if (last.level === 2 && last.strain === "NT") {
    return ev.hcp >= accept ? orPass(exact(3, "NT", auction)) : PASS;
  }
  return PASS;
}

function uncontested(seat: Seat, ev: HandEval, ours: BidEntry[], auction: AuctionState): Call {
  if (ours.length === 0) return opening(ev, false);
  const iOpened = ours[0]!.seat === seat;
  if (!iOpened && ours.length === 1) return firstResponse(ev, ours[0]!, auction);
  if (iOpened && ours.length === 1) {
    const own = ours[0]!.strain;
    if (own !== "NT" && ev.len[own as Suit] >= 6 && ev.hcp >= 14) {
      const again = cheapest(own, auction);
      if (again && again.type === "bid" && again.level <= 3) return again;
    }
    return PASS;
  }
  if (iOpened && ours.length === 2) return openerRebid(ev, ours[0]!, ours[1]!, auction);
  if (!iOpened && ours.length === 3) return responderRebid(ev, ours, auction);
  if (iOpened && ours.length === 4) return openerThird(ev, ours, auction);
  const last = ours[ours.length - 1]!;
  if (isGameLevel(last.level, last.strain)) return PASS;
  return PASS;
}

function lowestOvercall(ev: HandEval, auction: AuctionState, their: BidEntry): Call | null {
  const suits = (["S", "H", "D", "C"] as Suit[])
    .filter((suit) => ev.len[suit] >= 5 && suit !== their.strain)
    .sort((a, b) => ev.len[b] - ev.len[a] || (a === "S" ? -1 : 1));
  for (const suit of suits) {
    const call = cheapest(suit, auction);
    if (!call || call.type !== "bid") continue;
    const strong = ev.hcp >= 12 || ev.len[suit] >= 6;
    if (call.level === 1 && ev.hcp >= 8) return call;
    if (call.level === 2 && ev.hcp >= 10 && strong) return call;
    if (call.level === 3 && ev.len[suit] >= 6 && ev.hcp >= 10) return call;
  }
  return null;
}

/**
 * Called only when the opponents made the last bid. Raising partner again
 * after they have passed is the uncontested auction, not this function.
 * A competitive raise stops at game: the cheapest legal bid in a suit is
 * often a slam once the auction is already high, and that is not a raise.
 */
function competitive(
  seat: Seat,
  ev: HandEval,
  ours: BidEntry[],
  theirs: BidEntry[],
  auction: AuctionState,
): Call {
  const partner = partnerOf(seat);
  const theirLast = theirs[theirs.length - 1];
  if (!theirLast) return PASS;
  const firstSeat = bidHistory(auction)[0]?.seat;
  const partnerOpened = firstSeat === partner;
  const weOpened = firstSeat === seat;
  const myBids = ours.filter((entry) => entry.seat === seat);
  const partnerBid = [...ours].reverse().find((entry) => entry.seat === partner);

  if (partnerBid && isGameLevel(partnerBid.level, partnerBid.strain)) return PASS;
  if (theirLast.level >= 6) return PASS;
  if (theirLast.level >= 5 && ev.hcp < 16) return PASS;

  if (isLegalCall(auction, { type: "redouble" }) && myBids.length === 1 && !partnerBid && ev.hcp >= 10) {
    return { type: "redouble" };
  }

  const partnerDoubled = partnerHasLiveDouble(auction, seat);
  if (partnerDoubled && myBids.length === 0) {
    // Leaving the double in with four trumps and 9+ beats bidding on, measured against
    // demanding strong trumps for it; so does bidding past only their last suit.
    if (theirLast.strain !== "NT" && ev.len[theirLast.strain as Suit] >= 4 && ev.hcp >= 9 && theirLast.level <= 2) {
      return PASS;
    }
    const suit = (["S", "H", "D", "C"] as Suit[])
      .filter((candidate) => candidate !== theirLast.strain)
      .sort((a, b) => ev.len[b] - ev.len[a])[0];
    if (suit && ev.len[suit] >= 3) {
      const game = gameLevel(suit);
      if (ev.hcp >= 13) {
        const atGame = exact(game, suit, auction);
        if (atGame) return atGame;
      }
      const min = ev.hcp >= 10 ? 2 : 1;
      const call = cheapest(suit, auction, min) ?? cheapest(suit, auction);
      if (call && call.type === "bid" && call.level <= Math.min(3, game) && call.level <= theirLast.level + 1) {
        return call;
      }
    }
    return PASS;
  }

  // Partner opened or overcalled, and I have not spoken yet.
  if (partnerBid && myBids.length === 0) {
    if (partnerBid.level === 1 && partnerBid.strain === "NT") {
      // A reopening 1NT is 11–14, three points lighter than one in direct seat.
      const light = BID_RULES.balancing && reopened(auction, partner);
      return respondToOneNotrump(light ? { ...ev, hcp: ev.hcp - 3 } : ev, auction);
    }
    if (partnerBid.strain !== "NT" && ev.len[partnerBid.strain as Suit] >= 3) {
      const raised = competeInSuit(
        ev,
        partnerBid.strain,
        partnerBid.level,
        theirLast.level,
        auction,
        partnerOpened,
        weOpened,
      );
      if (raised) return raised;
    }
    if (BID_RULES.negativeDouble && partnerOpened) {
      const negative = negativeDouble(ev, auction, partnerBid, theirLast, theirs);
      if (negative) return negative;
    }
    const over = lowestOvercall(ev, auction, theirLast);
    if (over && ev.hcp >= 10) return over;
    if (ev.hcp >= 8 && ev.balanced && theirLast.level === 1) {
      return orPass(exact(1, "NT", auction) ?? exact(2, "NT", auction));
    }
    return PASS;
  }

  if (BID_RULES.negativeDouble && weOpened && myBids.length === 1 && !partnerBid && partnerHasLiveDouble(auction, seat)) {
    return answerNegativeDouble(ev, auction, myBids[0]!, theirLast);
  }

  // I bid, partner has not. Rebid a long suit once, and do not chase them to slam.
  if (myBids.length >= 1 && !partnerBid) {
    const own = myBids[0]!.strain;
    if (own !== "NT" && ev.len[own as Suit] >= 6 && ev.hcp >= 14 && theirLast.level <= 3) {
      const again = cheapest(own, auction);
      if (again && again.type === "bid" && again.level <= Math.min(gameLevel(own), theirLast.level + 1)) return again;
    }
    return PASS;
  }

  if (myBids.length === 0) {
    if (BID_RULES.balancing && !partnerBid) {
      const reopen = balance(ev, auction, theirs);
      if (reopen) return reopen;
    }
    // SAYC: 1NT overcall is 15–18 balanced with a guard in their suit.
    if (
      ev.balanced && ev.hcp >= 15 && ev.hcp <= 18 && theirLast.level === 1 && theirLast.strain !== "NT" &&
      stopper(ev, theirLast.strain as Suit) && theirs.length === 1
    ) {
      const nt = exact(1, "NT", auction);
      if (nt) return nt;
    }
    // A takeout double is short in their suit with support for the others, or a very strong hand.
    const theirSuits = new Set(theirs.map((entry) => entry.strain));
    const others = ALL_SUITS.filter((suit) => !theirSuits.has(suit));
    const supportsOthers = others.every((suit) => ev.len[suit] >= 3);
    if (
      theirLast.strain !== "NT" &&
      theirLast.level <= 2 &&
      ev.hcp >= 12 &&
      (ev.len[theirLast.strain as Suit] <= 2 ||
        (BID_RULES.lightTakeout && ev.len[theirLast.strain as Suit] === 3 && ev.hcp >= 13 &&
          others.some((suit) => (suit === "H" || suit === "S") && ev.len[suit] >= 4))) &&
      (supportsOthers || ev.hcp >= 17) &&
      isLegalCall(auction, { type: "double" })
    ) {
      return { type: "double" };
    }
    if (theirLast.strain === "NT" && theirLast.level === 1 && ev.hcp >= 16 && isLegalCall(auction, { type: "double" })) {
      return { type: "double" };
    }
    const overcall = lowestOvercall(ev, auction, theirLast);
    if (overcall) return overcall;
    if (ev.balanced && ev.hcp >= 15 && ev.hcp <= 17 && theirLast.level === 1) {
      return orPass(exact(1, "NT", auction));
    }
    return PASS;
  }

  // Both of us have bid, and they came back in. Compete, but stop at game.
  if (partnerBid && partnerBid.strain !== "NT" && ev.len[partnerBid.strain as Suit] >= 4) {
    const raised = competeInSuit(
      ev,
      partnerBid.strain,
      partnerBid.level,
      theirLast.level,
      auction,
      partnerOpened,
      weOpened,
    );
    if (raised) return raised;
  }
  return PASS;
}

/**
 * In the pass-out seat after their one-level suit opening and two passes, act on
 * about a king less than usual: partner, who passed, may hold the values.
 */
/** The lowest level at which a strain outranks a bid (1 with no bid). */
function lowestOver(previous: BidEntry | undefined, strain: Strain): number {
  if (!previous) return 1;
  const over = bidIndex(previous.level, previous.strain);
  let level = 1;
  while (bidIndex(level, strain) <= over) level += 1;
  return level;
}

/**
 * Whether their bids pushed this bid up: it is higher than it would have been over
 * our side's previous bid, but no jump over the bid just before it. 1♦–1♠–(2♥)–3♦
 * is a plain diamond rebid, not the jump that 1♦–1♠–3♦ would be.
 */
function pushedUp(history: BidEntry[], index: number): boolean {
  const entry = history[index]!;
  const before = history.slice(0, index);
  const ourPrevious = [...before].reverse().find((other) => sideOf(other.seat) === sideOf(entry.seat));
  return entry.level > lowestOver(ourPrevious, entry.strain) && entry.level === lowestOver(before[before.length - 1], entry.strain);
}

/** Whether this player's first bid came in the pass-out seat, after an opening and two passes. */
function reopened(auction: AuctionState, player: Seat): boolean {
  const at = auction.calls.findIndex((entry) => entry.seat === player && entry.call.type === "bid");
  if (at < 3) return false;
  const [opening, pass1, pass2] = auction.calls.slice(at - 3, at);
  return opening!.call.type === "bid" && sideOf(opening!.seat) !== sideOf(player) && pass1!.call.type === "pass" && pass2!.call.type === "pass";
}

function balance(ev: HandEval, auction: AuctionState, theirs: BidEntry[]): Call | null {
  const calls = auction.calls;
  if (theirs.length !== 1 || calls.length < 3) return null;
  const opened = theirs[0]!;
  if (opened.level !== 1 || opened.strain === "NT") return null;
  const lastTwo = calls.slice(-2);
  if (!lastTwo.every((entry) => entry.call.type === "pass")) return null;
  if (calls.some((entry) => entry.call.type === "double" || entry.call.type === "redouble")) return null;
  const suit = opened.strain as Suit;
  if (ev.balanced && ev.hcp >= 11 && ev.hcp <= 14 && stopper(ev, suit)) return exact(1, "NT", auction);
  const others = ALL_SUITS.filter((candidate) => candidate !== suit);
  if (ev.hcp >= 15 || (ev.hcp >= 9 && ev.len[suit] <= 2 && others.every((candidate) => ev.len[candidate] >= 3))) {
    if (isLegalCall(auction, { type: "double" })) return { type: "double" };
  }
  const long = others.filter((candidate) => ev.len[candidate] >= 5).sort((a, b) => ev.len[b] - ev.len[a]);
  for (const candidate of long) {
    const call = cheapest(candidate, auction);
    if (!call || call.type !== "bid") continue;
    if (call.level === 1 && ev.hcp >= 7) return call;
    if (call.level === 2 && ev.hcp >= 9) return call;
  }
  return null;
}

/**
 * After partner's one-level opening and their suit overcall: double to show four
 * cards in an unbid major (6+ points at the one level, 8+ at the two level) when
 * there is no fit to raise and no long suit worth bidding.
 */
function negativeDouble(ev: HandEval, auction: AuctionState, opened: BidEntry, theirLast: BidEntry, theirs: BidEntry[]): Call | null {
  if (opened.level !== 1 || opened.strain === "NT" || theirs.length !== 1) return null;
  if (theirLast.strain === "NT" || theirLast.level > 2) return null;
  if (!isLegalCall(auction, { type: "double" })) return null;
  if (ev.hcp < (theirLast.level === 1 ? 6 : 8)) return null;
  const unbidMajors = (["H", "S"] as Suit[]).filter((major) => major !== opened.strain && major !== theirLast.strain);
  if (!unbidMajors.some((major) => ev.len[major] >= 4)) return null;
  // A five-card major of our own with enough to bid it is shown directly.
  if (unbidMajors.some((major) => ev.len[major] >= 5 && ev.hcp >= 10)) return null;
  return { type: "double" };
}

/**
 * Opener after partner's negative double: show the unbid major, rebid a long suit,
 * bid notrump with their suit guarded, or defend with length and strength in it.
 */
function answerNegativeDouble(ev: HandEval, auction: AuctionState, opened: BidEntry, theirLast: BidEntry): Call {
  const theirSuit = theirLast.strain === "NT" ? null : (theirLast.strain as Suit);
  if (theirSuit && theirLast.level <= 2 && ev.len[theirSuit] >= 4 && suitHonors(ev, theirSuit) >= 2) return PASS;
  const mine = opened.strain as Suit;
  const strong = ev.hcp >= 16;
  const majors = (["S", "H"] as Suit[]).filter((major) => major !== mine && major !== theirSuit && ev.len[major] >= 4);
  for (const major of majors) {
    const call = cheapest(major, auction);
    if (call && call.type === "bid") {
      const jump = strong ? exact(call.level + 1, major, auction) : null;
      if (jump && jump.type === "bid" && jump.level < 4) return jump;
      if (call.level <= 3) return call;
    }
  }
  if (ev.len[mine] >= 6) {
    const call = cheapest(mine, auction);
    if (call && call.type === "bid" && call.level <= 3) return call;
  }
  if (theirSuit && stopper(ev, theirSuit) && ev.balanced) {
    const nt = cheapest("NT", auction);
    if (nt && nt.type === "bid" && nt.level <= (strong ? 3 : 2)) return nt;
  }
  const others = ALL_SUITS.filter((suit) => suit !== mine && suit !== theirSuit && ev.len[suit] >= 4);
  for (const suit of others) {
    const call = cheapest(suit, auction);
    if (call && call.type === "bid" && call.level <= 2) return call;
  }
  if (ev.len[mine] >= 5) {
    const call = cheapest(mine, auction);
    if (call && call.type === "bid" && call.level <= 2) return call;
  }
  // Partner promised four in an unbid major: three cards will do at the cheapest level.
  const three = (["S", "H"] as Suit[]).find((major) => major !== mine && major !== theirSuit && ev.len[major] >= 3);
  const fallback = three ? cheapest(three, auction) : null;
  return fallback && fallback.type === "bid" && fallback.level <= 2 ? fallback : PASS;
}

/**
 * The agreed trump suit for Blackwood: the last suit both partners have bid, or the
 * suit partner bid just before a jump to 4NT (1♥–4NT agrees hearts).
 */
function agreedSuit(ours: BidEntry[]): Suit | null {
  const before = ours[ours.length - 1];
  const implied = ours.length === 1 && before && before.strain !== "NT" ? (before.strain as Suit) : null;
  if (implied) return implied;
  for (let i = ours.length - 1; i >= 0; i--) {
    const entry = ours[i]!;
    if (entry.strain === "NT") continue;
    if (ours.some((other) => other.seat !== entry.seat && other.strain === entry.strain)) return entry.strain as Suit;
  }
  return null;
}

/**
 * Simple Blackwood, once a suit is agreed. Answer partner's 4NT with the number of
 * aces (5♣ none or four, 5♦ one, 5♥ two, 5♠ three); after our own 4NT, bid six of
 * the agreed suit unless two aces are missing, then stop at five. Returns null when
 * the auction is not a Blackwood one, or the opponents have bid over it.
 */
function blackwoodCall(seat: Seat, ev: HandEval, auction: AuctionState, ours: BidEntry[]): Call | null {
  const calls = auction.calls.filter((entry) => entry.call.type !== "pass");
  const last = calls[calls.length - 1];
  if (!last || sideOf(last.seat) !== sideOf(seat)) return null;
  const fourNT = ours.findIndex((entry) => entry.level === 4 && entry.strain === "NT");
  if (fourNT < 0) return null;
  const trump = agreedSuit(ours.slice(0, fourNT));
  if (!trump) return null;
  const asker = ours[fourNT]!.seat;
  const after = ours.slice(fourNT + 1);
  const myAces = ev.ranks.S.concat(ev.ranks.H, ev.ranks.D, ev.ranks.C).filter((rank) => rank === 14).length;
  if (asker === partnerOf(seat) && after.length === 0 && last.seat === asker) {
    const answer: Strain = (["C", "D", "H", "S", "C"] as Strain[])[myAces]!;
    return exact(5, answer, auction);
  }
  if (asker === seat && after.length === 1 && after[0]!.level === 5) {
    const shown = ({ C: 0, D: 1, H: 2, S: 3 } as Record<string, number>)[after[0]!.strain] ?? 0;
    const partnerAces = shown === 0 && myAces === 0 ? 4 : shown;
    if (myAces + partnerAces <= 2) return exact(5, trump, auction) ?? PASS;
    return exact(6, trump, auction) ?? PASS;
  }
  if (after.length >= 1) return PASS;
  return null;
}

/** A raise that is allowed to outbid the opponents, and is never higher than game. */
function competeInSuit(
  ev: HandEval,
  strain: Strain,
  partnerLevel: number,
  theirLevel: number,
  auction: AuctionState,
  partnerOpened: boolean,
  weOpened: boolean,
): Call | null {
  if (strain === "NT") return null;
  const suit = strain as Suit;
  if (ev.len[suit] < 3) return null;
  const points = supportPoints(ev, suit);
  const game = gameLevel(strain);
  const major = strain === "H" || strain === "S";
  // An overcall can be a weak hand. Bidding game opposite one needs extras.
  const majorGame =
    major && (partnerOpened ? points >= 13 : weOpened ? ev.hcp >= 14 : points >= 16);
  if ((strain === "C" || strain === "D") && ev.balanced && ev.hcp >= 15 && theirLevel <= 2) {
    const nt = exact(3, "NT", auction);
    if (nt) return nt;
  }
  if (majorGame) {
    const atGame = exact(4, strain, auction);
    if (atGame && atGame.type === "bid" && atGame.level <= theirLevel + 2) return atGame;
  }
  // Five of a minor is a poor competitive spot unless the suit itself is long.
  if (!major && ev.hcp >= 18 && ev.len[suit] >= 6) {
    const atGame = exact(5, strain, auction);
    if (atGame && atGame.type === "bid" && atGame.level <= theirLevel + 1) return atGame;
  }
  if (points >= 10) {
    const invite = Math.min(partnerLevel + 2, major ? 3 : 4);
    const jump = exact(invite, strain, auction);
    if (jump && jump.type === "bid" && jump.level <= theirLevel + 1 && jump.level < game) return jump;
  }
  if (points >= 6) {
    const simple = cheapest(strain, auction);
    if (
      simple &&
      simple.type === "bid" &&
      simple.level <= game &&
      simple.level < game &&
      simple.level <= theirLevel + 1 &&
      simple.level <= partnerLevel + 2 &&
      (simple.level < 4 || points >= 10)
    ) {
      return simple;
    }
  }
  return null;
}

function partnerHasLiveDouble(auction: AuctionState, seat: Seat): boolean {
  const partner = partnerOf(seat);
  let seenPartnerDouble = false;
  for (let i = auction.calls.length - 1; i >= 0; i--) {
    const entry = auction.calls[i]!;
    if (entry.call.type === "pass") continue;
    if (entry.seat === partner && entry.call.type === "double") {
      seenPartnerDouble = true;
      break;
    }
    if (entry.call.type === "bid" && sideOf(entry.seat) === sideOf(seat)) return false;
    if (entry.seat === partner) return false;
  }
  return seenPartnerDouble;
}

function selectCall(
  seat: Seat,
  hand: Card[],
  auction: AuctionState,
  vul: Record<"NS" | "EW", boolean>,
): Call {
  const ev = evaluate(hand);
  const history = bidHistory(auction);
  const ours = history.filter((entry) => sideOf(entry.seat) === sideOf(seat));
  const theirs = history.filter((entry) => sideOf(entry.seat) !== sideOf(seat));
  if (history.length === 0) return opening(ev, vul[sideOf(seat)]);
  const last = history[history.length - 1]!;
  const iHaveBid = ours.some((entry) => entry.seat === seat);
  // Responding to partner's overcall is a competitive action. Treating it as an
  // opening bid made advancers jump to game opposite an eight-count.
  const weOpened = sideOf(history[0]!.seat) === sideOf(seat);
  if (BID_RULES.blackwood) {
    const aces = blackwoodCall(seat, ev, auction, ours);
    if (aces) return aces;
  }
  if (theirs.length === 0 || (sideOf(last.seat) === sideOf(seat) && iHaveBid && (weOpened || !BID_RULES.ownAuctionOnly))) {
    return uncontested(seat, ev, ours, auction);
  }
  // We opened and partner answered, then they came in: go on as if they had not,
  // when the natural call is still available.
  const partnerLast = history.map((entry, i) => [entry, i] as const).filter(([entry]) => entry.seat === partnerOf(seat)).pop();
  const partnerPushed = BID_RULES.pushedBids && partnerLast !== undefined && pushedUp(history, partnerLast[1]);
  if (BID_RULES.competitiveContinuation && weOpened && ours.length >= 2 && partnerLast && !partnerPushed) {
    const natural = uncontested(seat, ev, ours, auction);
    const theirSuit = natural.type === "bid" && theirs.some((entry) => entry.strain === natural.strain);
    if (natural.type === "bid" && !theirSuit && isLegalCall(auction, natural)) return natural;
    // Opener whose natural rebid was in their suit: rebid a five-card suit, or notrump with a guard.
    const open = ours[0]!;
    if (open.seat === seat && ours.length === 2 && open.strain !== "NT" && ev.hcp >= 12) {
      const theirLast = theirs[theirs.length - 1]!;
      if (ev.balanced && theirLast.strain !== "NT" && stopper(ev, theirLast.strain as Suit)) {
        const nt = cheapest("NT", auction);
        const strongEnough = !BID_RULES.notrumpRanges || (nt?.type === "bid" && nt.level === 1) || ev.hcp >= 18;
        if (nt && nt.type === "bid" && nt.level <= 2 && strongEnough) return nt;
      }
      if (ev.len[open.strain as Suit] >= 5) {
        const again = cheapest(open.strain, auction);
        if (again && again.type === "bid" && again.level <= 3) return again;
      }
    }
  }
  return competitive(seat, ev, ours, theirs, auction);
}

/** A legal call chosen from a simplified Standard American agreement. Never sees partner's cards. */
export function chooseCall(
  seat: Seat,
  hand: Card[],
  auction: AuctionState,
  vul: Record<"NS" | "EW", boolean>,
): Call {
  const desired = selectCall(seat, hand, auction, vul);
  if (isLegalCall(auction, desired)) return desired;
  return PASS;
}
