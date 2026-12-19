import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanServer, forgetLastTable, joinTable, lastTable, saveLastTable, linkFromUrl, pauseFor, sendAction, ServerError, shareUrl, soloUrl, withWake } from "../src/online/client";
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

describe("the last table, offered on the first page", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is kept, read back, and forgotten", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    });
    expect(lastTable()).toBeNull();
    saveLastTable({ server: "https://8080-box.instabox.dev", table: "abcd2345" });
    expect(lastTable()).toEqual({ server: "https://8080-box.instabox.dev", table: "abcd2345" });
    // A link that does not read as a table is never offered.
    store.set("baize-last-table", JSON.stringify({ server: "javascript:alert(1)", table: "abcd2345" }));
    expect(lastTable()).toBeNull();
    store.set("baize-last-table", "not json");
    expect(lastTable()).toBeNull();
    saveLastTable({ server: "https://8080-box.instabox.dev", table: "abcd2345" });
    forgetLastTable();
    expect(lastTable()).toBeNull();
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

describe("a game server that is waking or resting", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("tells Instabox's pauses apart from the server's own refusals", () => {
    expect(pauseFor(503, "<html>waking</html>")).toBe("waking");
    expect(pauseFor(502, "")).toBe("waking");
    expect(pauseFor(409, '{"error":"operation_conflict"}')).toBe("waking");
    expect(pauseFor(409, '{"error":"machine_cooldown"}')).toBe("resting");
    expect(pauseFor(0, "")).toBe("waking");
    // The game server's own answers are not pauses.
    expect(pauseFor(409, '{"ok":false,"error":"not your turn"}')).toBeNull();
    expect(pauseFor(503, '{"error":"too many tables"}')).toBeNull();
    expect(pauseFor(404, '{"error":"no such table"}')).toBeNull();
  });

  const clock = () => {
    let now = 0;
    return { now: () => now, sleep: async (ms: number) => void (now += ms) };
  };

  it("keeps trying while the server wakes, then goes on", async () => {
    const seen: string[] = [];
    let calls = 0;
    const result = await withWake(
      async () => {
        calls += 1;
        if (calls < 3) throw new ServerError("server answered 503", 503, "waking");
        return "seated";
      },
      (pause) => seen.push(pause),
      clock(),
    );
    expect(result).toBe("seated");
    expect(calls).toBe(3);
    expect(seen).toEqual(["waking", "waking"]);
  });

  it("gives up after the wait, and does not wait out a cooldown", async () => {
    let calls = 0;
    const waking = withWake(async () => {
      calls += 1;
      throw new ServerError("server answered 503", 503, "waking");
    }, () => {}, { ...clock(), waitMs: 30_000 });
    await expect(waking).rejects.toThrow("503");
    expect(calls).toBe(11);
    calls = 0;
    const resting = withWake(async () => {
      calls += 1;
      throw new ServerError("machine_cooldown", 409, "resting");
    }, () => {}, clock());
    await expect(resting).rejects.toMatchObject({ pause: "resting" });
    expect(calls).toBe(1);
  });

  it("does not resend an action or a new seat that got no answer at all", async () => {
    let calls = 0;
    const lost = withWake(async () => {
      calls += 1;
      throw new ServerError("Failed to fetch", 0, "waking");
    }, () => {}, { ...clock(), retryNoAnswer: false });
    await expect(lost).rejects.toThrow("Failed to fetch");
    expect(calls).toBe(1);
  });

  it("takes a seat once a paused server answers", async () => {
    vi.useFakeTimers();
    const answers = [
      new Response("<html>Machine is waking up</html>", { status: 503, headers: { "Retry-After": "2" } }),
      new Response(JSON.stringify({ id: "abcd2345", token: "t1", seat: "E" }), { status: 200 }),
    ];
    const fetchStub = vi.fn(async () => answers.shift()!);
    vi.stubGlobal("fetch", fetchStub);
    const pauses: string[] = [];
    const joining = joinTable({ server: "https://s.example", table: "abcd2345" }, "Mike", "t1", undefined, (p) => pauses.push(p));
    await vi.advanceTimersByTimeAsync(3_000);
    await expect(joining).resolves.toEqual({ id: "abcd2345", token: "t1", seat: "E" });
    expect(pauses).toEqual(["waking"]);
    expect(fetchStub).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it("reports an action refused by the table, and one held up by a cooldown", async () => {
    const link = { server: "https://s.example", table: "abcd2345" };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ok: false, error: "not your turn" }), { status: 409 })));
    expect(await sendAction(link, "t", { type: "deal" } as never)).toEqual({ message: "not your turn", pause: null });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "machine_cooldown" }), { status: 409 })));
    expect(await sendAction(link, "t", { type: "deal" } as never)).toMatchObject({ pause: "resting" });
  });
});

describe("what friends see while the server wakes", () => {
  it("shows a waking or resting line instead of an error", async () => {
    const { friendsOverlay, lobbyPage, onlineHeaderNote } = await import("../src/ui/onlineView");
    const { freshModel } = await import("../src/ui/model");
    const model = freshModel();
    model.lang = "en";
    model.friends = { server: "https://s.example", name: "Mike", error: null, busy: true, pause: "waking" };
    expect(friendsOverlay(model)).toContain("waking up, one moment");
    const link = { server: "https://s.example", table: "abcd2345" };
    model.online = { link, token: "t", view: null, status: "connecting", name: "Mike", error: null, busy: true, pause: "waking" };
    expect(lobbyPage(model)).toContain("waking up, one moment");
    model.online = { link, token: "t", view: null, status: "resting", name: "Mike", error: null, busy: false };
    expect(lobbyPage(model)).toContain("short break");
    expect(onlineHeaderNote(model)).toContain("Your table is kept");
    model.lang = "zh";
    expect(onlineHeaderNote(model)).toContain("牌桌会保留");
  });
});
