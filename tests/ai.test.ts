import { describe, expect, it } from "vitest";
import { chooseCall } from "../src/engine/ai/bid";
import { chooseCard as chooseFromView, leadHint } from "../src/engine/ai/playCard";
import { playDeal, playRubber } from "../src/engine/ai/auto";
import { applyCall, createAuction } from "../src/engine/auction";
import { createDeck, dealHands, parseCards, shuffle } from "../src/engine/cards";
import { applyPlay, declarerTrickCount, legalPlays, playerView, startPlay } from "../src/engine/play";
import { contractedTrickScore } from "../src/engine/scoring";
import type { Call, Card, PlayState, Seat, Strain, Suit } from "../src/engine/types";

const NV = { NS: false, EW: false };

/** The robot's card, deciding from what the player to act can see. */
function chooseCard(state: PlayState, hint: Suit | null = null): Card {
  return chooseFromView(playerView(state), hint);
}

function cards(text: string): Card[] {
  const parsed = parseCards(text);
  if (parsed.length !== 13) throw new Error(`hand has ${parsed.length} cards`);
  return parsed;
}

function opening(hand: string, seat: Seat = "S"): Call {
  return chooseCall(seat, cards(hand), createAuction(seat), NV);
}

describe("partnership bidding", () => {
  it("passes a worthless hand, opens 1NT with a balanced 15–17, and opens a five-card major", () => {
    expect(opening("2S 3S 4S 5S 2H 3H 4H 5H 2D 3D 4D 2C 3C")).toEqual({ type: "pass" });
    expect(opening("AS KS 3S 2S AH 5H 4H KD 7D 6D QC 8C 4C")).toEqual({
      type: "bid",
      level: 1,
      strain: "NT",
    });
    expect(opening("AS QS JS 4S 3S KH 5H 4H AD 7D 6D KC 8C")).toEqual({
      type: "bid",
      level: 1,
      strain: "S",
    });
  });

  it("opens a seven-card weak hand at the three level", () => {
    expect(opening("KS QS JS TS 9S 8S 7S 4H 2D 3D QC 8C 2C")).toEqual({
      type: "bid",
      level: 3,
      strain: "S",
    });
  });

  it("keeps 2♣ for strong hands and never opens it as a weak two", () => {
    expect(opening("4S 3S 2S 6H 5H 4H 4D KC QC JC 9C 8C 7C")).toEqual({ type: "pass" });
    expect(opening("4S 3S 2S KH QH JH 9H 8H 6H 4D 3D 6C 5C")).toEqual({ type: "bid", level: 2, strain: "H" });
  });

  it("raises partner's major by range and answers 1NT with Stayman", () => {
    let auction = createAuction("S");
    auction = applyCall(auction, { type: "bid", level: 1, strain: "S" });
    auction = applyCall(auction, { type: "pass" });
    const limit = "KS QS 4S AH 3H 2H AD 6D 5D 4D 9C 8C 2C";
    expect(chooseCall("N", cards("KS 8S 4S QH 3H 2H AD 6D 5D 4D 9C 8C 2C"), auction, NV)).toEqual({
      type: "bid",
      level: 2,
      strain: "S",
    });
    expect(chooseCall("N", cards(limit), auction, NV).type).toBe("bid");
    expect(chooseCall("N", cards(limit), auction, NV)).toMatchObject({ level: 4, strain: "S" });

    let nt = createAuction("S");
    nt = applyCall(nt, { type: "bid", level: 1, strain: "NT" });
    nt = applyCall(nt, { type: "pass" });
    expect(chooseCall("N", cards("AS KS 4S 3S AH 5H 4H 2H 6D 5D 9C 8C 2C"), nt, NV)).toEqual({
      type: "bid",
      level: 2,
      strain: "C",
    });
  });

  it("rebids 2NT with a balanced 18–19 after a one-level response", () => {
    const hand = cards("AS KS 4S 3S AH QH 2H KD 4D 3D KC 6C 5C");
    let auction = createAuction("S");
    expect(chooseCall("S", hand, auction, NV)).toEqual({ type: "bid", level: 1, strain: "C" });
    auction = applyCall(auction, { type: "bid", level: 1, strain: "C" });
    auction = applyCall(auction, { type: "pass" });
    auction = applyCall(auction, { type: "bid", level: 1, strain: "H" });
    auction = applyCall(auction, { type: "pass" });
    expect(chooseCall("S", hand, auction, NV)).toEqual({ type: "bid", level: 2, strain: "NT" });
  });
});

describe("robot table", () => {
  it("always calls and plays legally through a full deal", () => {
    for (let seed = 1; seed <= 25; seed++) {
      const hands = dealHands(shuffle(createDeck(), seed), "N");
      const outcome = playDeal(hands, "N", NV);
      expect(outcome.auction.finished).toBe(true);
      if (!outcome.contract || !outcome.play) {
        expect(outcome.score.resultText).toBe("Passed out");
        continue;
      }
      expect(outcome.play.finished).toBe(true);
      expect(outcome.play.tricks).toHaveLength(13);
      const won = Object.values(outcome.play.tricksWon).reduce((sum, n) => sum + n, 0);
      expect(won).toBe(13);
      if (outcome.score.made) {
        expect(outcome.score.below[outcome.score.declaringSide!]).toBe(contractedTrickScore(outcome.contract));
      } else {
        expect(outcome.score.below).toEqual({ NS: 0, EW: 0 });
      }
    }
  });

  it("follows suit when it has the suit led", () => {
    const hands = {
      N: parseCards("AS KS QS JS TS 9S 8S AD KD QD 9D 8D 7D"),
      E: parseCards("2S 3S 4S 5S 6S 7S 2H 3H 4H 5H 6H 7H 8H"),
      S: parseCards("AH KH QH JH TH 9H 8H AC KC QC JC TC 9C"),
      W: parseCards("2D 3D 4D 5D 6D 7D 8D 2C 3C 4C 5C 6C 7C"),
    };
    let state = startPlay({ level: 1, strain: "NT", declarer: "S", multiplier: 1 }, hands);
    state = applyPlay(state, legalPlays(state)[0]!);
    const card = chooseCard(state);
    expect(card.suit).toBe(state.currentTrick[0]!.card.suit);
  });

  it("passes a game that has already been bid", () => {
    const south = cards("KS 8S 4S QH 6H 3H AD 8D 5D 4D 9C 7C 2C");
    let auction = createAuction("N");
    const calls: Call[] = [
      { type: "bid", level: 1, strain: "S" },
      { type: "bid", level: 2, strain: "D" },
      { type: "bid", level: 3, strain: "S" },
      { type: "pass" },
      { type: "bid", level: 4, strain: "S" },
      { type: "pass" },
    ];
    for (const call of calls) auction = applyCall(auction, call);
    expect(chooseCall("S", south, auction, NV)).toEqual({ type: "pass" });
  });

  it("does not outbid the opponents past game", () => {
    let auction = createAuction("N");
    const calls: Call[] = [
      { type: "bid", level: 1, strain: "S" },
      { type: "pass" },
      { type: "bid", level: 2, strain: "S" },
      { type: "bid", level: 5, strain: "H" },
    ];
    for (const call of calls) auction = applyCall(auction, call);
    const north = cards("AS QS JS 9S 7S 5H 4H 3H KD 8D 6D KC 4C");
    expect(chooseCall("N", north, auction, NV)).toEqual({ type: "pass" });
  });

  it("raises a balanced 2NT response to 3NT and keeps a minimum two-over-one below game", () => {
    const opener = cards("AS 8S 6S 3S KH 7H 5H QD 8D 4D KC 9C 4C");
    let auction = createAuction("S");
    auction = applyCall(auction, { type: "bid", level: 1, strain: "C" });
    auction = applyCall(auction, { type: "pass" });
    auction = applyCall(auction, { type: "bid", level: 2, strain: "NT" });
    auction = applyCall(auction, { type: "pass" });
    expect(chooseCall("S", opener, auction, NV)).toEqual({ type: "bid", level: 3, strain: "NT" });

    const minimum = cards("AS KS 8S 6S 4S QH 5H 8D 4D KC QC 7C 3C");
    let suit = createAuction("S");
    suit = applyCall(suit, { type: "bid", level: 1, strain: "S" });
    suit = applyCall(suit, { type: "pass" });
    suit = applyCall(suit, { type: "bid", level: 2, strain: "C" });
    suit = applyCall(suit, { type: "pass" });
    expect(chooseCall("S", minimum, suit, NV)).toEqual({ type: "bid", level: 3, strain: "C" });
  });

  it("transfers a five-card major and invites with eight or nine", () => {
    let nt = createAuction("S");
    nt = applyCall(nt, { type: "bid", level: 1, strain: "NT" });
    nt = applyCall(nt, { type: "pass" });
    expect(chooseCall("N", cards("8S 5S 3S KH QH 9H 6H 4H 8D 7D 3D 9C 2C"), nt, NV)).toEqual({
      type: "bid",
      level: 2,
      strain: "D",
    });

    let transferred = nt;
    transferred = applyCall(transferred, { type: "bid", level: 2, strain: "D" });
    transferred = applyCall(transferred, { type: "pass" });
    transferred = applyCall(transferred, { type: "bid", level: 2, strain: "H" });
    transferred = applyCall(transferred, { type: "pass" });
    expect(chooseCall("N", cards("7S 5S AH QH 9H 8H 6H 4H 7D 3D KC 4C 2C"), transferred, NV)).toEqual({
      type: "bid",
      level: 3,
      strain: "H",
    });
  });

  it("leads a sequence rather than an unsupported ace", () => {
    const hands = {
      N: parseCards("2S 6S 7S 8H 9H TH JH QH KH AH 2C 3C 4C"),
      E: parseCards("KS QS JS TS 9S 4H 3H 2H 5D 6D 7D 8D 9D"),
      S: parseCards("8S 9S TH JH QH 5H 6H 7H AD KD QD JD TD"),
      W: parseCards("AS 5S 4S 3S KH QH 7H 2H 8D 6D 4D 9C 5C"),
    };
    const state = startPlay({ level: 3, strain: "NT", declarer: "S", multiplier: 1 }, hands);
    const lead = chooseCard(state);
    expect(lead.suit).toBe("H");
    expect(lead.rank).toBeGreaterThanOrEqual(12);
  });

  it("does not play the ace on partner's winning king", () => {
    const hands = {
      N: parseCards("KS 3S AC"),
      E: parseCards("5S 3C"),
      S: parseCards("AS 2S 4C"),
      W: parseCards("4S 2C"),
    };
    let state = startPlay({ level: 3, strain: "NT", declarer: "S", multiplier: 1 }, hands);
    state = applyPlay(state, parseCards("2C")[0]!);
    state = applyPlay(state, parseCards("AC")[0]!);
    state = applyPlay(state, parseCards("3C")[0]!);
    state = applyPlay(state, parseCards("4C")[0]!);
    state = applyPlay(state, parseCards("KS")[0]!);
    state = applyPlay(state, parseCards("5S")[0]!);
    expect(chooseCard(state)).toEqual({ suit: "S", rank: 2 });
  });

  it("plays third hand high when partner leads a low card", () => {
    const hands = {
      N: parseCards("2H 3H 5S 6S 7S 8S 9S 2D 3D 4D 5D 6D 7D"),
      E: parseCards("QH 7H 6H TS JS 8D 9D TD 2C 3C 4C 5C 6C"),
      S: parseCards("AH 8H 9H AS KS QS AD KD QD AC KC QC JD"),
      W: parseCards("KH JH 4H 5H TH 2S 3S 4S JC TC 9C 8C 7C"),
    };
    let state = startPlay({ level: 3, strain: "NT", declarer: "S", multiplier: 1 }, hands);
    state = applyPlay(state, parseCards("4H")[0]!);
    state = applyPlay(state, parseCards("2H")[0]!);
    expect(chooseCard(state)).toEqual({ suit: "H", rank: 12 });
  });

  it("plays the cheaper of touching honours in third seat", () => {
    const hands = {
      N: parseCards("2H 3H 5S 6S 7S 8S 9S 2D 3D 4D 5D 6D 7D"),
      E: parseCards("KH QH 6H TS JS 8D 9D TD 2C 3C 4C 5C 6C"),
      S: parseCards("AH 8H 9H AS KS QS AD KD QD AC 7C QC JD"),
      W: parseCards("JH TH 4H 5H 7H 2S 3S 4S JC TC 9C 8C KC"),
    };
    let state = startPlay({ level: 3, strain: "NT", declarer: "S", multiplier: 1 }, hands);
    state = applyPlay(state, parseCards("4H")[0]!);
    state = applyPlay(state, parseCards("2H")[0]!);
    expect(chooseCard(state)).toEqual({ suit: "H", rank: 12 });
  });

  it("wins third hand with a card the last player cannot beat", () => {
    const hands = {
      N: parseCards("AS KS 7S 4S 2S 9H 7H 5H 4H QD 9D AC JC"),
      E: parseCards("6S 5S AH KH TH KD 8D 6D QC TC 9C 8C 3C"),
      S: parseCards("QS 9S 3S QH 6H 3H AD JD 7D 4D 6C 5C 2C"),
      W: parseCards("JS TS 8S JH 8H 2H TD 5D 3D 2D KC 7C 4C"),
    };
    let state = startPlay({ level: 4, strain: "S", declarer: "N", multiplier: 1 }, hands);
    for (const code of "AH 3H 2H 4H 8C 2C KC AC AS 5S 3S 8S 2S 6S".split(" ")) state = applyPlay(state, parseCards(code)[0]!);
    // Dummy holds Q 9 with the J and 10 still out: the 9 would lose to the 10.
    expect(chooseCard(state)).toEqual({ suit: "S", rank: 12 });
  });

  it("takes a simple finesse with an ace-queen in third seat", () => {
    const hands = {
      N: parseCards("AD 2H 3H 4H 5H 2S 3S 4S 5S 6S 7S 8S 9S"),
      E: parseCards("2D 6H 7H KH 5D 6D 7D 8D 9D TS JS QS KS"),
      S: parseCards("3D AH QH 8H AS 2C 3C 4C 5C 6C 7C 8C 9C"),
      W: parseCards("4D 9H TH JH TD JD QD KD TC JC QC KC AC"),
    };
    let state = startPlay({ level: 3, strain: "NT", declarer: "N", multiplier: 1 }, hands);
    for (const code of "2D 3D 4D AD 2H 6H".split(" ")) state = applyPlay(state, parseCards(code)[0]!);
    expect(chooseCard(state)).toEqual({ suit: "H", rank: 12 });
  });

  it("draws trumps from the top with nine of them, dropping a doubleton queen", () => {
    const hands = {
      N: parseCards("KS TS 9S AH KH JH TH 9H 4H QD TD AC 8C"),
      E: parseCards("JS 8S 6S 5S 8H 2H KD 7D 4D 2D QC JC 4C"),
      S: parseCards("AS 4S 2S 7H 5H 3H 9D 5D 3D KC 9C 6C 2C"),
      W: parseCards("QS 7S 3S QH 6H AD JD 8D 6D TC 7C 5C 3C"),
    };
    let state = startPlay({ level: 2, strain: "H", declarer: "N", multiplier: 1 }, hands);
    for (const code of "QC KC 3C AC AH 2H 3H 6H".split(" ")) state = applyPlay(state, parseCards(code)[0]!);
    expect(chooseCard(state)).toEqual({ suit: "H", rank: 13 });
    // Later in the deal as it was played, West plays the ace over dummy's spot card:
    // no finesse is possible against the visible dummy.
    state = startPlay({ level: 2, strain: "H", declarer: "N", multiplier: 1 }, hands);
    const played = "QC KC 3C AC AH 2H 3H 6H 4H 8H 5H QH 5C 8C JC 2C 4C 6C 7C 9H KS 5S 2S 3S 9S 6S AS 7S 3D 6D TD KD 2D 5D";
    for (const code of played.split(" ")) state = applyPlay(state, parseCards(code)[0]!);
    expect(state.turn).toBe("W");
    expect(chooseCard(state)).toEqual({ suit: "D", rank: 14 });
  });

  it("invites game after a 1NT response with sixteen to eighteen and a six-card major", () => {
    let auction = createAuction("S");
    for (const call of [{ type: "pass" }, { type: "pass" }, { type: "bid", level: 1, strain: "H" }, { type: "pass" }, { type: "bid", level: 1, strain: "NT" }, { type: "pass" }] as Call[]) {
      auction = applyCall(auction, call);
    }
    expect(chooseCall("N", cards("KS TS 9S AH KH JH TH 9H 4H QD TD AC 8C"), auction, NV)).toEqual({ type: "bid", level: 3, strain: "H" });
    auction = applyCall(auction, { type: "bid", level: 3, strain: "H" });
    auction = applyCall(auction, { type: "pass" });
    expect(chooseCall("S", cards("AS 4S 2S 7H 5H 3H 9D 5D 3D KC 9C 6C 2C"), auction, NV)).toEqual({ type: "bid", level: 4, strain: "H" });
  });

  it("follows SAYC ranges for responder's second bid", () => {
    const after = (dealer: Seat, calls: string[]) => {
      let auction = createAuction(dealer);
      for (const text of calls) {
        const call: Call = text === "p" ? { type: "pass" } : { type: "bid", level: +text[0]!, strain: text.slice(1) as Call extends { strain: infer S } ? S : never };
        auction = applyCall(auction, call);
      }
      return auction;
    };
    // Deal 3: 1♠–2♣–3♣ with 12 points and no diamond guard. Five clubs and 3NT both fail, so pass.
    const north = cards("KS 6S KH QH TH 6H JD 5D QC JC TC 8C 2C");
    expect(chooseCall("N", north, after("S", ["1S", "p", "2C", "p", "3C", "p"]), NV)).toEqual({ type: "pass" });
    // 1♦–1♠–1NT: thirteen points bid game, eleven invites with 2NT.
    const auction = after("N", ["1D", "p", "1S", "p", "1NT", "p"]);
    expect(chooseCall("S", cards("KS QS 7S 4S AH 8H 3H KD 9D 4D QC 7C 2C"), auction, NV)).toEqual({ type: "bid", level: 3, strain: "NT" });
    expect(chooseCall("S", cards("KS QS 7S 4S AH 8H 3H 5D 9D 4D QC 7C 2C"), auction, NV)).toEqual({ type: "bid", level: 2, strain: "NT" });
    // 1NT–2♦–2♥ with exactly five hearts and game values: offer 3NT, and opener with three hearts picks 4♥.
    const transfer = after("N", ["1NT", "p", "2D", "p", "2H", "p"]);
    expect(chooseCall("S", cards("9S 4S KH JH 8H 6H 3H AD 7D 4D QC 8C 5C"), transfer, NV)).toEqual({ type: "bid", level: 3, strain: "NT" });
    const backToOpener = after("N", ["1NT", "p", "2D", "p", "2H", "p", "3NT", "p"]);
    expect(chooseCall("N", cards("AS KS 4S QH 9H 2H KD QD 5D 3D AC 7C 2C"), backToOpener, NV)).toEqual({ type: "bid", level: 4, strain: "H" });
  });

  it("needs seventeen for a reverse and keeps a two-over-one response alive", () => {
    const auction = (calls: Call[]) => calls.reduce(applyCall, createAuction("N"));
    const oneD1S: Call[] = [{ type: "bid", level: 1, strain: "D" }, { type: "pass" }, { type: "bid", level: 1, strain: "S" }, { type: "pass" }];
    // 14 points with four hearts and five diamonds: no 2♥ reverse, rebid the diamonds.
    expect(chooseCall("N", cards("7S 3S AH KH 8H 4H KD QD 9D 6D 2D 9C 5C"), auction(oneD1S), NV)).toEqual({ type: "bid", level: 2, strain: "D" });
    // 18 points: the reverse is fine.
    expect(chooseCall("N", cards("7S 3S AH KH QH 4H AD QD 9D 6D 2D KC 5C"), auction(oneD1S), NV)).toEqual({ type: "bid", level: 2, strain: "H" });
    // 1♠–2♣ forces one round, so a balanced minimum rebids 2NT rather than passing.
    const twoOverOne: Call[] = [{ type: "bid", level: 1, strain: "S" }, { type: "pass" }, { type: "bid", level: 2, strain: "C" }, { type: "pass" }];
    expect(chooseCall("N", cards("AS QS 8S 5S 2S KH 7H 3H QD 9D 4D JC 6C"), auction(twoOverOne), NV)).toEqual({ type: "bid", level: 2, strain: "NT" });
  });

  it("makes a takeout double only with support for the other suits", () => {
    let auction = applyCall(createAuction("W"), { type: "bid", level: 1, strain: "D" });
    // Short in diamonds but only two clubs: overcall the spades instead of doubling.
    expect(chooseCall("N", cards("AS KS 9S 7S 3S KH QH 8H 4H 6D 4D JC 9C"), auction, NV).type).not.toBe("double");
    expect(chooseCall("N", cards("AS KS 9S 7S KH QH 8H 4H 6D JC 9C 5C 2C"), auction, NV)).toEqual({ type: "double" });
  });

  it("leads partner's overcalled suit with the standard card", () => {
    let auction = createAuction("N");
    for (const call of [
      { type: "bid", level: 1, strain: "H" }, { type: "bid", level: 1, strain: "S" }, { type: "bid", level: 2, strain: "H" },
      { type: "pass" }, { type: "bid", level: 4, strain: "H" }, { type: "pass" }, { type: "pass" }, { type: "pass" },
    ] as Call[]) auction = applyCall(auction, call);
    expect(leadHint(auction, "E")).toBeNull();
    expect(leadHint(auction, "W")).toBe("S");
    const hands = {
      N: parseCards("AS 2S KH QH TH 9H 8H KD QD JD AC 3C 2C"),
      E: parseCards("KS QS JS 9S 8S AH 7H AD 8D 7D KC QC 4C"),
      S: parseCards("6S 5S 4S JH 6H 5H 4H TD 9D 6D JC TC 9C"),
      W: parseCards("TS 7S 3S 3H 2H 5D 4D 3D 2D 8C 7C 6C 5C"),
    };
    const state = startPlay({ level: 4, strain: "H", declarer: "N", multiplier: 1 }, hands);
    expect(state.turn).toBe("E");
    // Against a suit contract, lead the ace of partner's suit rather than underlead it.
    expect(chooseCard(state, "D")).toEqual({ suit: "D", rank: 14 });
    // From three small cards in partner's suit, lead the top one.
    expect(chooseCard({ ...state, turn: "W" as Seat }, "S")).toEqual({ suit: "S", rank: 10 });
  });

  it("ruffs a loser in the hand with fewer trumps before drawing trumps", () => {
    const hands = {
      S: parseCards("AS KS QS JS 9S AH 8H 7H 2H AD 3D AC 2C"),
      N: parseCards("8S 7S 6S KD QD JD 9D 8D KC QC JC 4C 3C"),
      W: parseCards("TS 5S KH QH JH TH TD 7D 6D TC 9C 8C 7C"),
      E: parseCards("4S 3S 2S 9H 6H 5H 4H 3H 5D 4D 2D 6C 5C"),
    };
    let state = startPlay({ level: 4, strain: "S", declarer: "S", multiplier: 1 }, hands);
    for (const code of "KH 3C 3H AH".split(" ")) state = applyPlay(state, parseCards(code)[0]!);
    expect(state.turn).toBe("S");
    // Dummy is void in hearts with three trumps: lead a losing heart to ruff, not the A♠.
    expect(chooseCard(state)).toEqual({ suit: "H", rank: 2 });
  });

  it("does not finesse against a player who has shown out", () => {
    const hands = {
      N: parseCards("AS JS KH QH TH KD JD 8D 4D AC QC 9C 2C"),
      E: parseCards("TS 8S 5S 4S AH 4H AD 9D 7D 3D 2D TC 5C"),
      S: parseCards("KS 9S 3S 6H 5H 3H 2H TD 5D KC 8C 7C 3C"),
      W: parseCards("QS 7S 6S 2S JH 9H 8H 7H QD 6D JC 6C 4C"),
    };
    let state = startPlay({ level: 3, strain: "NT", declarer: "N", multiplier: 1 }, hands);
    for (const code of "4S 3S QS AS JS 5S 9S 2S AC 5C 3C 4C QC TC 7C 6C 2C 2D".split(" ")) {
      state = applyPlay(state, parseCards(code)[0]!);
    }
    // East has shown out, so West holds the J♣: dummy wins with the king.
    expect(chooseCard(state)).toEqual({ suit: "C", rank: 13 });
  });

  it("forces the missing ace with an honour in third seat, and wins second hand when partner cannot", () => {
    const hands = {
      N: parseCards("AS JS KH QH TH KD JD 8D 4D AC QC 9C 2C"),
      E: parseCards("TS 8S 5S 4S AH 4H AD 9D 7D 3D 2D TC 5C"),
      S: parseCards("KS 9S 3S 6H 5H 3H 2H TD 5D KC 8C 7C 3C"),
      W: parseCards("QS 7S 6S 2S JH 9H 8H 7H QD 6D JC 6C 4C"),
    };
    const after = (codes: string) => {
      let state = startPlay({ level: 3, strain: "NT", declarer: "N", multiplier: 1 }, hands);
      for (const code of codes.split(" ")) state = applyPlay(state, parseCards(code)[0]!);
      return state;
    };
    const start = "4S 3S QS AS JS 5S 9S 2S AC 5C 3C 4C QC TC 7C 6C 2C 2D 8C JC 6S 4D 8S KS 5D 6D";
    // North holds K J 8 of diamonds with the A, Q and 9 out: the J, not the 8.
    expect(chooseCard(after(start))).toEqual({ suit: "D", rank: 11 });
    // Every diamond but East's A 7 is gone, so East takes North's J with the ace.
    const later = `${start} 8D 9D TS 2H 7S 9C 3D TD QD KD KH 4H 3H 7H JD`;
    expect(chooseCard(after(later))).toEqual({ suit: "D", rank: 14 });
  });

  it("discards rather than ruffing partner's winning card", () => {
    const hands = {
      N: parseCards("KS 6S KH QH TH 6H JD 5D QC JC TC 8C 2C"),
      E: parseCards("TS 5S 4S 3S 5H 4H KD QD 8D 7D 6D 4D KC"),
      S: parseCards("AS QS JS 9S 2S 7H 3H AD 9D 9C 7C 5C 4C"),
      W: parseCards("8S 7S AH JH 9H 8H 2H TD 3D 2D AC 6C 3C"),
    };
    let state = startPlay({ level: 5, strain: "C", declarer: "N", multiplier: 1 }, hands);
    const played = "KD AD 2D 5D 4C 3C 8C KC 6D 9D TD JD QC 3S 5C AC 3D 2C 4D 7C 9C 6C TC 4H 6S 4S 9S 7S AS 8S KS 5S QS 2H 6H TS JS 8H TH 5H 2S 9H";
    for (const code of played.split(" ")) state = applyPlay(state, parseCards(code)[0]!);
    // South's 2♠ is the last spade and wins the trick: North keeps the J♣.
    expect(chooseCard(state).suit).toBe("H");
  });

  it("wins with dummy's ace over a singleton, discards under partner's ace, and drops a doubleton queen", () => {
    // Deal 4 of seed 851135155: 5♣ by North, which went down one.
    const hands = {
      N: parseCards("4S JH 2H AD JD 8D KC TC 9C 8C 6C 3C 2C"),
      E: parseCards("KS TS 7S 5S 3S 2S KH 9H 6H KD TD 6D 7C"),
      S: parseCards("AS QS 8S AH QH 8H 4H 3H QD 4D AC JC 4C"),
      W: parseCards("JS 9S 6S TH 7H 5H 9D 7D 5D 3D 2D QC 5C"),
    };
    const after = (codes: string) => {
      let state = startPlay({ level: 5, strain: "C", declarer: "N", multiplier: 1 }, hands);
      for (const code of codes.split(" ").filter(Boolean)) state = applyPlay(state, parseCards(code)[0]!);
      return state;
    };
    // Trick 1: North has one spade, so dummy wins now rather than ducking to West's 9.
    expect(chooseCard(after("5S"))).toEqual({ suit: "S", rank: 14 });
    // Trick 2 as played: dummy's ace will win West's J♠, so North keeps its trumps.
    expect(chooseCard(after("5S 8S 9S 4S JS")).suit).not.toBe("C");
    // Trick 3 as played: ten trumps missing the queen, so dummy takes the ace, not the jack.
    expect(chooseCard(after("5S 8S 9S 4S JS 2C 2S QS 3C 7C"))).toEqual({ suit: "C", rank: 14 });
    // Played out by the robots, 5♣ now makes twelve tricks.
    let state = after("");
    while (!state.finished) state = applyPlay(state, chooseCard(state));
    expect(declarerTrickCount(state)).toBe(12);
  });

  it("avoids grand slams on ordinary deals", () => {
    let grand = 0;
    let games = 0;
    let gamesMade = 0;
    for (let seed = 1; seed <= 80; seed++) {
      const dealer = (["N", "E", "S", "W"] as const)[(seed - 1) % 4]!;
      const hands = dealHands(shuffle(createDeck(), seed * 17 + 3), dealer);
      const outcome = playDeal(hands, dealer, NV);
      if (!outcome.contract) continue;
      if (outcome.contract.level >= 7) grand += 1;
      const strain = outcome.contract.strain;
      const gameLevel = strain === "C" || strain === "D" ? 5 : strain === "NT" ? 3 : 4;
      if (outcome.contract.level >= gameLevel) {
        games += 1;
        if (outcome.score.made) gamesMade += 1;
      }
    }
    expect(grand).toBe(0);
    expect(games).toBeGreaterThan(10);
    expect(gamesMade / games).toBeGreaterThan(0.35);
  });

  it("finishes a rubber inside eighty deals", () => {
    for (const seed of [11, 29, 47]) {
      const { rubber, deals } = playRubber(seed, 80);
      expect(deals.length).toBeGreaterThan(0);
      expect(deals.length).toBeLessThanOrEqual(80);
      expect(rubber.rubberOver).toBe(true);
      expect(rubber.nsGames === 2 || rubber.ewGames === 2).toBe(true);
      const total = rubber.above.NS + rubber.banked.NS + rubber.below.NS;
      expect(total).toBeGreaterThan(0);
    }
  });
});

describe("bidding in competition and toward slam", () => {
  const after = (dealer: Seat, calls: string[]) => {
    let auction = createAuction(dealer);
    for (const text of calls) {
      const call: Call =
        text === "p" ? { type: "pass" } : text === "X" ? { type: "double" } : { type: "bid", level: +text[0]!, strain: text.slice(1) as Strain };
      auction = applyCall(auction, call);
    }
    return auction;
  };
  const bid = (level: number, strain: Strain): Call => ({ type: "bid", level, strain });

  it("opens a shapely ten-count by the rule of 20", () => {
    expect(opening("AS KS 9S 7S 3S KH TH 8H 6H 4H 4D 9C 2C")).toEqual(bid(1, "S"));
  });

  it("makes a negative double, and opener shows the major", () => {
    const overcall = after("N", ["1C", "1S"]);
    expect(chooseCall("S", cards("8S 4S KH QH 8H 3H 9D 7D 5D 3D 2D JC 2C"), overcall, NV)).toEqual({ type: "double" });
    const answer = after("N", ["1C", "1S", "X", "p"]);
    expect(chooseCall("N", cards("AS 7S 3S AH JH 9H 4H 8D 6D KC QC 7C 4C"), answer, NV)).toEqual(bid(2, "H"));
  });

  it("reopens in the pass-out seat on a light hand short in their suit", () => {
    const passedOut = after("E", ["1D", "p", "p"]);
    expect(chooseCall("N", cards("KS 9S 7S 3S AH 8H 4H 2H 6D QC 9C 5C 3C"), passedOut, NV)).toEqual({ type: "double" });
  });

  it("bids 6NT over 1NT with the points, and invites with 4NT", () => {
    const opened = after("N", ["1NT", "p"]);
    expect(chooseCall("S", cards("AS 7S 3S KH QH 2H AD QD 9D 4D KC 7C 2C"), opened, NV)).toEqual(bid(6, "NT"));
    expect(chooseCall("S", cards("AS 7S 3S KH QH 2H AD JD 9D 4D QC 7C 2C"), opened, NV)).toEqual(bid(4, "NT"));
    const invited = after("N", ["1NT", "p", "4NT", "p"]);
    expect(chooseCall("N", cards("KS QS 4S AH 5H 4H KD 7D 6D 5D AC 8C 3C"), invited, NV)).toEqual(bid(6, "NT"));
    expect(chooseCall("N", cards("KS JS 4S AH 5H 4H KD 7D 6D 5D AC 8C 3C"), invited, NV)).toEqual({ type: "pass" });
  });

  it("asks for aces once a major is agreed, and stops at five missing two", () => {
    const north = cards("AS KS 3S AH KH QH 9H 4H KD 5D 3D 7C 2C");
    expect(chooseCall("N", north, after("N", ["1H", "p", "4H", "p"]), NV)).toEqual(bid(4, "NT"));
    const asked = after("N", ["1H", "p", "4H", "p", "4NT", "p"]);
    expect(chooseCall("S", cards("QS 7S 4S JH TH 6H 2H AD QD 9D KC QC 4C"), asked, NV)).toEqual(bid(5, "D"));
    expect(chooseCall("N", north, after("N", ["1H", "p", "4H", "p", "4NT", "p", "5D", "p"]), NV)).toEqual(bid(6, "H"));
    expect(chooseCall("N", north, after("N", ["1H", "p", "4H", "p", "4NT", "p", "5C", "p"]), NV)).toEqual(bid(5, "H"));
  });

  it("keeps opener's 2NT for 18–19 when they compete over the response", () => {
    const auction = after("S", ["1D", "X", "1H", "2D"]);
    expect(chooseCall("S", cards("KS JS 8S 2S TH 7H AD KD JD 2D QC 9C 3C"), auction, NV)).toEqual({ type: "pass" });
    expect(chooseCall("S", cards("AS QS 8S 2S KH 7H AD KD JD 2D QC 9C 3C"), auction, NV)).toEqual(bid(2, "NT"));
  });

  it("does not read a rebid their overcall pushed up as a jump", () => {
    const responder = cards("JS 9S 8S 3S 2S KH AD 7D 2D JC 7C 5C 2C");
    // 1♦–1♠–3♦ is a jump, 16–18: game with nine.
    expect(chooseCall("S", responder, after("N", ["1D", "p", "1S", "p", "3D", "p"]), NV)).toEqual(bid(3, "NT"));
    // 1♦–1♠–(2♥)–3♦ is only the rebid at the level left.
    expect(chooseCall("S", responder, after("N", ["1D", "p", "1S", "2H", "3D", "3H"]), NV)).not.toEqual(bid(3, "NT"));
  });

  it("answers a reopening 1NT as 11–14, not 15–17", () => {
    const hand = cards("QS 7S 2S 8H 5H 4H KD JD 6D 3D AC 9C 2C");
    expect(chooseCall("S", hand, after("N", ["1NT", "p"]), NV)).toEqual(bid(3, "NT"));
    expect(chooseCall("S", hand, after("E", ["1H", "p", "p", "1NT", "p"]), NV)).not.toEqual(bid(3, "NT"));
  });

  it("never passes partner's one of a minor with 10+ points and long support", () => {
    // Six diamonds, ten points, nothing else to show: a limit raise.
    expect(chooseCall("S", cards("8S 2S 9H 3H AD QD JD 7D 6D 4D KC 5C 2C"), after("N", ["1D", "p"]), NV)).toEqual(bid(3, "D"));
    // Sixteen with six clubs: 3NT with a guard in every other suit, otherwise five clubs.
    expect(chooseCall("S", cards("KS 2S AH 4H 3H KD 2D AC QC 9C 7C 6C 5C"), after("N", ["1C", "p"]), NV)).toEqual(bid(3, "NT"));
    expect(chooseCall("S", cards("5S 2S AH 4H 3H KD 2D AC KC QC 9C 7C 6C"), after("N", ["1C", "p"]), NV)).toEqual(bid(5, "C"));
    // Opener has nothing to add to 1♣–3NT, even with six clubs.
    expect(chooseCall("N", cards("AS 5S 3S KH 2H QD 8D KC JC 8C 4C 3C 2C"), after("N", ["1C", "p", "3NT", "p"]), NV)).toEqual({ type: "pass" });
    // Over the limit raise, a minimum passes and fourteen bids game.
    expect(chooseCall("N", cards("AS 5S 3S KH 2H QD 8D KC JC 8C 4C 3C 2C"), after("N", ["1C", "p", "3C", "p"]), NV)).toEqual({ type: "pass" });
  });

  it("keeps bidding after an overcall over the response, but not in their suit", () => {
    const call = chooseCall("W", cards("AS TS 7S 3S 4H AD JD 8D AC KC JC 9C 3C"), after("W", ["1C", "p", "1H", "1S"]), NV);
    expect(call.type).toBe("bid");
    expect(call).not.toMatchObject({ strain: "S" });
  });
  it("in notrump keeps its last stopper and knocks out the ace of its long suit", () => {
    // Deal 1 of seed 790510850: 2NT by West, which went down four.
    const hands = {
      N: parseCards("KS TS 8S 7S 3S AH 9D 7D 6D 2D 9C 8C 5C"),
      E: parseCards("QS JS 4S QH 8H 6H 4H 2H QD JD 5D 7C 4C"),
      S: parseCards("AS 6S TH 5H 3H AD 4D 3D KC JC TC 3C 2C"),
      W: parseCards("9S 5S 2S KH JH 9H 7H KD TD 8D AC QC 6C"),
    };
    let state = startPlay({ level: 2, strain: "NT", declarer: "W", multiplier: 1 }, hands);
    for (const code of "9C 4C KC AC".split(" ")) state = applyPlay(state, parseCards(code)[0]!);
    // The Q♣ is West's last club stopper with J 10 3 out, and hearts give four tricks once
    // the ace is gone: the K♥ from the short hand, not the Q♣ or a spade.
    expect(chooseCard(state)).toEqual({ suit: "H", rank: 13 });
  });
});
