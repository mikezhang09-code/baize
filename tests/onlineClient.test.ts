import { describe, expect, it } from "vitest";
import { cleanServer, linkFromUrl, shareUrl, soloUrl } from "../src/online/client";
import { turnFor, toScreen } from "../src/online/rotate";
import { SEATS } from "../src/engine/types";
import type { TableView } from "../src/online/protocol";
import { newRubber } from "../src/engine/rubber";
import { createAuction, applyCall } from "../src/engine/auction";

describe("table links", () => {
  it("treats the plain page as the solo game", () => {
    expect(linkFromUrl("https://mikezhang09-code.github.io/baize/")).toBeNull();
    expect(linkFromUrl("https://mikezhang09-code.github.io/baize/#play")).toBeNull();
    // A table without a server cannot be reached from GitHub Pages: still solo.
    expect(linkFromUrl("https://mikezhang09-code.github.io/baize/?table=abcd2345")).toBeNull();
  });

  it("reads the table and server from a shared link", () => {
    const link = linkFromUrl("https://mikezhang09-code.github.io/baize/?table=abcd2345&server=https%3A%2F%2F8080-box.instabox.dev%2F");
    expect(link).toEqual({ table: "abcd2345", server: "https://8080-box.instabox.dev" });
    expect(shareUrl("https://mikezhang09-code.github.io/baize/?seed=4#x", link!)).toBe(
      "https://mikezhang09-code.github.io/baize/?table=abcd2345&server=https%3A%2F%2F8080-box.instabox.dev",
    );
    // A page served by the game server itself needs no server in its link.
    const own = linkFromUrl("https://8080-box.instabox.dev/?table=abcd2345");
    expect(own).toEqual({ table: "abcd2345", server: "https://8080-box.instabox.dev" });
    expect(shareUrl("https://8080-box.instabox.dev/", own!)).toBe("https://8080-box.instabox.dev/?table=abcd2345");
    expect(soloUrl("https://x.github.io/baize/?table=abcd2345&server=https%3A%2F%2Fa.b")).toBe("https://x.github.io/baize/");
  });

  it("accepts only https servers, or http on this computer", () => {
    expect(cleanServer(" https://a.example/path/ ")).toBe("https://a.example");
    expect(cleanServer("http://a.example")).toBe("");
    expect(cleanServer("http://localhost:8080")).toBe("http://localhost:8080");
    expect(cleanServer("javascript:alert(1)")).toBe("");
    expect(linkFromUrl("https://x.github.io/baize/?table=ab<script>&server=https://a.b")).toBeNull();
  });
});

describe("turning the table", () => {
  it("puts every player at the bottom with their partner opposite", () => {
    for (const you of SEATS) {
      const turn = turnFor(you);
      expect(turn.toScreen[you]).toBe("S");
      const partner = SEATS[(SEATS.indexOf(you) + 2) % 4]!;
      expect(turn.toScreen[partner]).toBe("N");
      expect(turn.swap).toBe(you === "E" || you === "W");
      for (const seat of SEATS) expect(turn.toTable[turn.toScreen[seat]]).toBe(seat);
    }
  });

  it("swaps the sides for a player sitting East", () => {
    const rubber = { ...newRubber(5), dealer: "N" as const, ewGames: 1, above: { NS: 50, EW: 120 }, below: { NS: 40, EW: 0 } };
    let auction = createAuction("N");
    auction = applyCall(auction, { type: "pass" });
    const view: TableView = {
      id: "t",
      version: 1,
      you: "E",
      phase: "bid",
      seats: [],
      rubber,
      history: [{ deal: 1, dealer: "W", text: "x", ns: 0, ew: 120, game: true }],
      hands: { N: [], E: [{ suit: "S", rank: 14 }], S: [], W: [] },
      auction,
      play: null,
      score: null,
      vulAtDeal: { NS: false, EW: true },
      notice: null,
    };
    const screen = toScreen(view);
    expect(screen.hands!.S).toEqual([{ suit: "S", rank: 14 }]);
    expect(screen.rubber!.nsGames).toBe(1);
    expect(screen.rubber!.ewGames).toBe(0);
    expect(screen.rubber!.above).toEqual({ NS: 120, EW: 50 });
    expect(screen.rubber!.dealer).toBe("E");
    expect(screen.vulAtDeal).toEqual({ NS: true, EW: false });
    expect(screen.history[0]).toMatchObject({ ns: 120, ew: 0, dealer: "N" });
    expect(screen.auction!.dealer).toBe("E");
    expect(screen.auction!.calls[0]!.seat).toBe("E");
  });
});
