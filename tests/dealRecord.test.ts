import { describe, expect, it } from "vitest";
import { playDeal } from "../src/engine/ai/auto";
import { createDeck, dealHands, shuffle } from "../src/engine/cards";
import { dealFileName, dealMarkdown } from "../src/ui/dealRecord";

const NV = { NS: false, EW: false };

function record(seed: number) {
  const hands = dealHands(shuffle(createDeck(), seed), "N");
  const outcome = playDeal(hands, "N", NV);
  return { outcome, text: dealMarkdown({ seed, dealNumber: 1, hands, auction: outcome.auction, play: outcome.play, score: outcome.score, vulnerable: NV }) };
}

describe("deal record", () => {
  it("writes the hands, every call and every trick", () => {
    let seed = 1;
    let found = record(seed);
    while (!found.outcome.play) found = record(++seed);
    const { outcome, text } = found;
    expect(text).toContain(`# Baize deal 1, seed ${seed}`);
    expect(text).toContain("## Hands at the start");
    expect(text).toContain("## Bidding");
    expect(text).toContain("## Play");
    expect(text).toContain(outcome.score.resultText);
    const bidRows = text.split("## Bidding")[1]!.split("Call by call:")[0]!.split("\n").filter((line) => line.startsWith("| ") && !line.startsWith("| West") && !line.startsWith("| ---"));
    const calls = bidRows.flatMap((line) => line.split("|").slice(1, -1).map((cell) => cell.trim()).filter(Boolean));
    expect(calls).toHaveLength(outcome.auction.calls.length);
    const trickRows = text.split("## Play")[1]!.split("\n").filter((line) => /^\| \d+ \|/.test(line));
    expect(trickRows).toHaveLength(13);
    const steps = text.split("Call by call:")[1]!.split("## Play")[0]!.split("\n").filter((line) => /^\d+\. /.test(line));
    expect(steps).toHaveLength(outcome.auction.calls.length);
    const first = outcome.play!.tricks[0]!;
    const seatName = { N: "North", E: "East", S: "South", W: "West" } as const;
    expect(trickRows[0]).toMatch(new RegExp(`^\\| 1 \\| ${seatName[first.cards[0]!.seat]} \\|`));
    const spades = text.split("```")[1]!.match(/♠/g) ?? [];
    expect(spades).toHaveLength(4);
  });

  it("handles a passed-out deal and names the file by seed and deal", () => {
    let seed = 1;
    let found = record(seed);
    while (found.outcome.play && seed < 400) found = record(++seed);
    expect(found.outcome.play).toBeNull();
    expect(found.text).toContain("passed out");
    expect(found.text).not.toContain("## Play");
    expect(dealFileName({ seed: 99, dealNumber: 3 })).toBe("baize-seed-99-deal-3.md");
  });
});
