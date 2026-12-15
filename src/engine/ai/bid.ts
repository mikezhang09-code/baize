import {
  bidHistory,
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
  if (ev.hcp < 12) return PASS;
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
  if ((ev.len.H >= 4 || ev.len.S >= 4) && ev.hcp >= 8) return orPass(exact(2, "C", auction));
  if (ev.hcp >= 10) return orPass(exact(3, "NT", auction));
  if (ev.hcp >= 8) return orPass(exact(2, "NT", auction));
  return PASS;
}

function respondToTwoNotrump(ev: HandEval, auction: AuctionState): Call {
  if (ev.len.H >= 6) return orPass(exact(4, "H", auction) ?? exact(3, "H", auction));
  if (ev.len.S >= 6) return orPass(exact(4, "S", auction) ?? exact(3, "S", auction));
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
    return PASS;
  }

  if (open.level === 2 && open.strain === "C") {
    if (ev.balanced && ev.hcp <= 24) return orPass(exact(2, "NT", auction) ?? exact(3, "NT", auction));
    if (ev.balanced) return orPass(exact(3, "NT", auction));
    const suit = openingSuit(ev);
    return orPass(cheapest(suit, auction));
  }

  if (open.level === 2 && open.strain === "NT") return PASS;

  // 1m/1M – 2NT shows a balanced 13–15 with no fit. Bid the game.
  if (response.level === 2 && response.strain === "NT" && open.level === 1 && open.strain !== "NT") {
    const own = open.strain;
    if ((own === "H" || own === "S") && ev.len[own] >= 6) return orPass(exact(4, own, auction));
    return orPass(exact(3, "NT", auction));
  }

  // Partner raised our suit.
  if (response.strain === open.strain && response.strain !== "NT") {
    const raisedSimple = response.level === open.level + 1;
    const limit = response.level === open.level + 2 && !isGameLevel(response.level, response.strain);
    if (isGameLevel(response.level, response.strain)) {
      // Slam only in the agreed strain, and only at exactly six.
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
    return PASS;
  }

  if (response.strain !== "NT" && response.strain !== open.strain) {
    const shown = response.strain as Suit;
    if (ev.len[shown] >= 4) {
      // A two-over-one shows about 10 points, not a force to game by itself.
      if (response.level >= 2) {
        return ev.hcp >= 15 ? orPass(gameBid(ev, shown, auction)) : orPass(exact(3, shown, auction));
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
    return orPass(cheapest(open.strain, auction));
  }
  const second = (["S", "H", "D", "C"] as Suit[]).find(
    (suit) => suit !== open.strain && ev.len[suit] >= 4,
  );
  if (second && ev.hcp >= 12) {
    const call = cheapest(second, auction);
    if (call && call.type === "bid" && call.level <= 2) return call;
  }
  if (response.level === 1) return orPass(exact(1, "NT", auction) ?? exact(2, "NT", auction));
  return PASS;
}

function responderRebid(ev: HandEval, ours: BidEntry[], auction: AuctionState): Call {
  const open = ours[0]!;
  const response = ours[1]!;
  const rebid = ours[2]!;

  if (open.level === 1 && open.strain === "NT" && response.level === 2 && response.strain === "C") {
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

  if (open.level === 1 && open.strain === "NT" && response.level === 2 && response.strain === "D" && rebid.strain === "H") {
    if (ev.hcp >= 10) return orPass(exact(4, "H", auction));
    if (ev.hcp >= 8) return orPass(exact(3, "H", auction));
    return PASS;
  }
  if (open.level === 1 && open.strain === "NT" && response.level === 2 && response.strain === "H" && rebid.strain === "S") {
    if (ev.hcp >= 10) return orPass(exact(4, "S", auction));
    if (ev.hcp >= 8) return orPass(exact(3, "S", auction));
    return PASS;
  }

  if (rebid.level === 2 && rebid.strain === "NT") {
    return ev.hcp >= 7 ? orPass(exact(3, "NT", auction)) : PASS;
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
    if (first && ev.len[first] > ev.len[second]) return orPass(cheapest(first, auction));
    return PASS;
  }

  if (isGameLevel(rebid.level, rebid.strain)) return PASS;
  return PASS;
}

function openerThird(ev: HandEval, ours: BidEntry[], auction: AuctionState): Call {
  const rebid = ours[2]!;
  const last = ours[3]!;
  if (isGameLevel(last.level, last.strain)) return PASS;
  // Invite: 1NT-2C-2H-3H
  if (last.strain === rebid.strain && last.level === rebid.level + 1 && last.strain !== "NT") {
    const suit = last.strain as Suit;
    const accepts = ev.len[suit] >= 3 ? ev.hcp >= 16 : ev.hcp >= 17;
    return accepts ? orPass(gameBid(ev, suit, auction)) : PASS;
  }
  if (last.level === 2 && last.strain === "NT") {
    return ev.hcp >= 16 ? orPass(exact(3, "NT", auction)) : PASS;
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
    if (partnerBid.level === 1 && partnerBid.strain === "NT") return respondToOneNotrump(ev, auction);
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
    const over = lowestOvercall(ev, auction, theirLast);
    if (over && ev.hcp >= 10) return over;
    if (ev.hcp >= 8 && ev.balanced && theirLast.level === 1) {
      return orPass(exact(1, "NT", auction) ?? exact(2, "NT", auction));
    }
    return PASS;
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
    if (
      theirLast.strain !== "NT" &&
      theirLast.level <= 2 &&
      ev.hcp >= 12 &&
      ev.len[theirLast.strain as Suit] <= 2 &&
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
  if (theirs.length === 0 || (sideOf(last.seat) === sideOf(seat) && iHaveBid)) {
    return uncontested(seat, ev, ours, auction);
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
