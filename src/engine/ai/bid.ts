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

function sideVulnerable(vul: Record<"NS" | "EW", boolean>, seat: Seat): boolean {
  return vul[sideOf(seat)];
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
  const long = (["S", "H", "D", "C"] as Suit[]).filter((suit) => ev.len[suit] >= 6);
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
    if (open.strain !== "NT" && ev.len[suit] >= 3 && ev.hcp >= 8) {
      const target = ev.hcp >= 15 ? gameLevel(suit) : open.level + 1;
      return orPass(cheapest(suit, auction, Math.min(target, 7)));
    }
    return PASS;
  }
  if (open.strain === "NT") return PASS;

  const support = ev.len[suit];
  if ((suit === "H" || suit === "S") && support >= 3) {
    const points = supportPoints(ev, suit);
    if (points < 6) return PASS;
    if (points <= 9) return orPass(exact(2, suit, auction));
    if (points <= 12) return orPass(exact(3, suit, auction) ?? exact(4, suit, auction));
    return orPass(cheapest(suit, auction, gameLevel(suit)));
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
  if (ev.len.H >= 6 && ev.len.H >= ev.len.S) return orPass(exact(2, "D", auction));
  if (ev.len.S >= 6) return orPass(exact(2, "H", auction));
  if ((ev.len.H >= 4 || ev.len.S >= 4) && ev.hcp >= 8) return orPass(exact(2, "C", auction));
  if (ev.hcp >= 10) return orPass(exact(3, "NT", auction));
  if (ev.hcp >= 8) return orPass(exact(2, "NT", auction));
  return PASS;
}

function respondToTwoNotrump(ev: HandEval, auction: AuctionState): Call {
  if (ev.len.H >= 6) return orPass(exact(4, "H", auction) ?? cheapest("H", auction, 3));
  if (ev.len.S >= 6) return orPass(exact(4, "S", auction) ?? cheapest("S", auction, 3));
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

  // Partner raised our suit.
  if (response.strain === open.strain && response.strain !== "NT") {
    const raisedSimple = response.level === open.level + 1;
    const limit = response.level === open.level + 2 && !isGameLevel(response.level, response.strain);
    if (isGameLevel(response.level, response.strain)) {
      return ev.hcp >= 20 ? orPass(cheapest(open.strain, auction, 6)) : PASS;
    }
    if (limit) return ev.hcp >= 14 ? orPass(cheapest(open.strain, auction, gameLevel(open.strain))) : PASS;
    if (raisedSimple) {
      if (ev.hcp >= 18) return orPass(cheapest(open.strain, auction, gameLevel(open.strain)));
      if (ev.hcp >= 16) return orPass(cheapest(open.strain, auction, response.level + 1));
      return PASS;
    }
  }

  if (response.level === 1 && response.strain === "NT") {
    if (ev.hcp >= 18 && ev.balanced) return orPass(exact(2, "NT", auction) ?? exact(3, "NT", auction));
    const own = open.strain as Suit;
    if (open.strain !== "NT" && ev.len[own] >= 6) return orPass(cheapest(own, auction));
    return PASS;
  }

  if (response.strain !== "NT" && response.strain !== open.strain) {
    const shown = response.strain as Suit;
    if (ev.len[shown] >= 4) {
      const floor = response.level >= 2 ? 4 : 2;
      const level = ev.hcp >= 18 ? gameLevel(shown) : ev.hcp >= 16 ? Math.max(floor, 3) : floor;
      return orPass(cheapest(shown, auction, Math.min(level, gameLevel(shown))));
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
    if (rebid.strain === "H" && ev.len.H >= 4) {
      return ev.hcp >= 10 ? orPass(cheapest("H", auction, 4)) : orPass(cheapest("H", auction, 3));
    }
    if (rebid.strain === "S" && ev.len.S >= 4) {
      return ev.hcp >= 10 ? orPass(cheapest("S", auction, 4)) : orPass(cheapest("S", auction, 3));
    }
    if (ev.hcp >= 10) return orPass(exact(3, "NT", auction));
    if (ev.hcp >= 8) return orPass(exact(2, "NT", auction));
    return PASS;
  }

  if (open.level === 1 && open.strain === "NT" && response.level === 2 && response.strain === "D" && rebid.strain === "H") {
    return ev.hcp >= 10 ? orPass(exact(4, "H", auction)) : PASS;
  }
  if (open.level === 1 && open.strain === "NT" && response.level === 2 && response.strain === "H" && rebid.strain === "S") {
    return ev.hcp >= 10 ? orPass(exact(4, "S", auction)) : PASS;
  }

  if (rebid.level === 2 && rebid.strain === "NT") {
    return ev.hcp >= 7 ? orPass(exact(3, "NT", auction)) : PASS;
  }
  if (rebid.level === 3 && rebid.strain === "NT") return PASS;

  if (rebid.strain === response.strain && response.strain !== "NT") {
    if (isGameLevel(rebid.level, rebid.strain)) return PASS;
    if (ev.hcp >= 12) return orPass(cheapest(rebid.strain, auction, gameLevel(rebid.strain)));
    return PASS;
  }

  if (rebid.strain !== "NT" && rebid.strain !== open.strain && rebid.strain !== response.strain) {
    const first = open.strain === "NT" ? null : (open.strain as Suit);
    const second = rebid.strain as Suit;
    if (ev.len[second] >= 4 && ev.hcp >= 12) {
      return orPass(cheapest(second, auction, gameLevel(second)));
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
    return ev.hcp >= 16 ? orPass(cheapest(last.strain, auction, gameLevel(last.strain))) : PASS;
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

function competitive(
  seat: Seat,
  ev: HandEval,
  ours: BidEntry[],
  theirs: BidEntry[],
  auction: AuctionState,
  vul: Record<"NS" | "EW", boolean>,
): Call {
  const partner = partnerOf(seat);
  const last = theirs[theirs.length - 1] ?? ours[ours.length - 1];
  if (!last) return PASS;
  const weOwnLast = sideOf(last.seat) === sideOf(seat);

  if (weOwnLast && isGameLevel(last.level, last.strain) && ev.hcp < 18) return PASS;
  if (!weOwnLast && last.level >= 5 && ev.hcp < 16) return PASS;

  // Partner opened and they interfered before I spoke.
  if (ours.length === 1 && ours[0]!.seat === partner && theirs.length >= 1) {
    const open = ours[0]!;
    if (open.strain !== "NT" && ev.len[open.strain as Suit] >= 3) {
      const points = supportPoints(ev, open.strain as Suit);
      if (points >= 13) return orPass(cheapest(open.strain, auction, gameLevel(open.strain)));
      if (points >= 10) return orPass(cheapest(open.strain, auction, 3));
      if (points >= 6) return orPass(cheapest(open.strain, auction, 2));
    }
    const over = lowestOvercall(ev, auction, theirs[theirs.length - 1]!);
    if (over && ev.hcp >= 10) return over;
    if (ev.hcp >= 8 && ev.balanced) return orPass(exact(1, "NT", auction) ?? exact(2, "NT", auction));
    return PASS;
  }

  // I opened, partner has not bid, they have.
  if (ours.length === 1 && ours[0]!.seat === seat && theirs.length >= 1) {
    const own = ours[0]!.strain;
    if (own !== "NT" && ev.len[own as Suit] >= 6 && ev.hcp >= 14) return orPass(cheapest(own, auction));
    return PASS;
  }

  // Partner made a takeout double: look at the raw call list via last non-pass of partner.
  const partnerDoubled = partnerHasLiveDouble(auction, seat);
  if (partnerDoubled && ours.filter((entry) => entry.seat === seat).length === 0) {
    const theirSuit = theirs[theirs.length - 1];
    if (theirSuit && theirSuit.strain !== "NT" && ev.len[theirSuit.strain as Suit] >= 4 && ev.hcp >= 9) {
      return PASS;
    }
    const suit = (["S", "H", "D", "C"] as Suit[])
      .filter((candidate) => !theirSuit || candidate !== theirSuit.strain)
      .sort((a, b) => ev.len[b] - ev.len[a])[0];
    if (suit && ev.len[suit] >= 3) {
      const min = ev.hcp >= 10 ? 2 : 1;
      return orPass(cheapest(suit, auction, min) ?? cheapest(suit, auction));
    }
  }

  if (isLegalCall(auction, { type: "redouble" }) && ours.length === 1 && ev.hcp >= 10) {
    return { type: "redouble" };
  }

  if (!weOwnLast && theirs.length > 0 && ours.filter((entry) => entry.seat === seat).length === 0) {
    const theirBid = theirs[theirs.length - 1]!;
    if (
      theirBid.strain !== "NT" &&
      theirBid.level <= 2 &&
      ev.hcp >= 12 &&
      ev.len[theirBid.strain as Suit] <= 2 &&
      isLegalCall(auction, { type: "double" })
    ) {
      return { type: "double" };
    }
    if (theirBid.strain === "NT" && theirBid.level === 1 && ev.hcp >= 16 && isLegalCall(auction, { type: "double" })) {
      return { type: "double" };
    }
    const overcall = lowestOvercall(ev, auction, theirBid);
    if (overcall) return overcall;
    if (ev.balanced && ev.hcp >= 15 && ev.hcp <= 17 && theirBid.level === 1) {
      return orPass(exact(1, "NT", auction));
    }
  }

  // Raise partner's overcall with real support.
  const partnerBid = [...ours].reverse().find((entry) => entry.seat === partner);
  if (partnerBid && partnerBid.strain !== "NT" && ev.len[partnerBid.strain as Suit] >= 3 && ev.hcp >= 8 && !weOwnLast) {
    const strain = partnerBid.strain;
    if (ev.hcp >= 13) return orPass(cheapest(strain, auction, gameLevel(strain)));
    return orPass(cheapest(strain, auction, partnerBid.level + 1));
  }

  if (!sideVulnerable(vul, seat) && weOwnLast) return PASS;
  return PASS;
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
  if (theirs.length === 0) return uncontested(seat, ev, ours, auction);
  return competitive(seat, ev, ours, theirs, auction, vul);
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
