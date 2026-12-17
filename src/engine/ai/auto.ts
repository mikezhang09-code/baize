import { chooseCall } from "./bid";
import { chooseCard, leadHint } from "./playCard";
import { contractOf, createAuction, turnOf, applyCall } from "../auction";
import { createDeck, dealHands, shuffle } from "../cards";
import { applyPlay, declarerTrickCount, playerView, startPlay } from "../play";
import { scoreDeal } from "../scoring";
import { applyDeal, newRubber, vulnerability } from "../rubber";
import type { AuctionState, Card, Contract, DealScore, PlayState, RubberState, Seat } from "../types";

export interface DealOutcome {
  dealer: Seat;
  hands: Record<Seat, Card[]>;
  auction: AuctionState;
  contract: Contract | null;
  play: PlayState | null;
  score: DealScore;
}

export function playDeal(
  hands: Record<Seat, Card[]>,
  dealer: Seat,
  vul: Record<"NS" | "EW", boolean>,
): DealOutcome {
  let auction = createAuction(dealer);
  let guard = 0;
  while (!auction.finished) {
    if (++guard > 80) throw new Error("auction did not finish");
    const seat = turnOf(auction);
    const call = chooseCall(seat, hands[seat], auction, vul);
    auction = applyCall(auction, call);
  }
  const contract = contractOf(auction);
  if (!contract) {
    return {
      dealer,
      hands,
      auction,
      contract: null,
      play: null,
      score: scoreDeal({ contract: null, tricksWonByDeclarer: 0, hands, vulnerable: vul }),
    };
  }
  let play = startPlay(contract, hands);
  const hint = leadHint(auction, play.openingLeader);
  guard = 0;
  while (!play.finished) {
    if (++guard > 60) throw new Error("play did not finish");
    play = applyPlay(play, chooseCard(playerView(play), play.tricks.length === 0 && play.currentTrick.length === 0 ? hint : null));
  }
  const score = scoreDeal({
    contract,
    tricksWonByDeclarer: declarerTrickCount(play),
    hands,
    vulnerable: vul,
  });
  return { dealer, hands, auction, contract, play, score };
}

export function playRubber(seed: number, maxDeals = 80): { rubber: RubberState; deals: DealOutcome[] } {
  let rubber = newRubber(seed);
  const deals: DealOutcome[] = [];
  while (!rubber.rubberOver && deals.length < maxDeals) {
    const dealer = rubber.dealer;
    const vul = vulnerability(rubber);
    const hands = dealHands(shuffle(createDeck(), seed + rubber.dealNumber * 997), dealer);
    const outcome = playDeal(hands, dealer, vul);
    deals.push(outcome);
    rubber = applyDeal(rubber, outcome.score);
  }
  return { rubber, deals };
}
