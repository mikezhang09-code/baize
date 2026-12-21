import { afterEach, describe, expect, it, vi } from "vitest";
import { boardConditions, boardHands } from "../bench/match";
import { chooseCall } from "../src/engine/ai/bid";
import { adviseCall, advisePlay } from "../src/engine/ai/coach";
import { chooseCard, leadHint } from "../src/engine/ai/playCard";
import { chooseCardBySampling } from "../src/engine/ai/sampler";
import { applyCall, contractOf, createAuction, turnOf } from "../src/engine/auction";
import { cardKey, handDiagram, parseCards } from "../src/engine/cards";
import { applyPlay, playerView, startPlay } from "../src/engine/play";
import type { AuctionState, Call, Card, PlayState, Seat } from "../src/engine/types";
import { SEATS } from "../src/engine/types";
import { explainCall, emptyWhyLog } from "../src/engine/ai/why";
import { apiBase, askAi, askAiChat, callLines, callPrompt, defaultAiSettings, followUpMessages, followUpsLeft, listModels, MAX_FOLLOW_UPS, MAX_QUESTION, loadAiSettings, loadModelList, modelChoices, playLines, playPrompt, saveModelList, type AiSettings } from "../src/ui/coach";

const NV = { NS: false, EW: false };

function cards(text: string): Card[] {
  return parseCards(text);
}

function auctionOf(dealer: Seat, calls: Call[]): AuctionState {
  let auction = createAuction(dealer);
  for (const call of calls) auction = applyCall(auction, call);
  return auction;
}

const P: Call = { type: "pass" };
const bid = (level: number, strain: "C" | "D" | "H" | "S" | "NT"): Call => ({ type: "bid", level, strain });

/** A benchmark board bid and played by the robots up to the given trick, with its auction. */
function board(seed: number, number: number, trick: number): { play: PlayState; auction: AuctionState } | null {
  const { dealer, vul } = boardConditions(number);
  const hands = boardHands(seed, number, dealer);
  let auction = createAuction(dealer);
  while (!auction.finished) {
    const seat = turnOf(auction);
    auction = applyCall(auction, chooseCall(seat, hands[seat], auction, vul));
  }
  const contract = contractOf(auction);
  if (!contract) return null;
  let play = startPlay(contract, hands);
  const hint = leadHint(auction, play.openingLeader);
  while (play.tricks.length < trick - 1) {
    const opening = play.tricks.length === 0 && play.currentTrick.length === 0;
    play = applyPlay(play, chooseCard(playerView(play), opening ? hint : null));
  }
  return { play, auction };
}

describe("the coach's call", () => {
  it("suggests the robots' own call and says what it shows", () => {
    const hand = cards("AS KS 7S 2S AH 9H 4H KD QD 5D 8C 6C 3C");
    const advice = adviseCall("S", hand, createAuction("S"), NV);
    expect(advice.call).toEqual(bid(1, "NT"));
    expect(advice.hcp).toBe(16);
    expect(advice.balanced).toBe(true);
    expect(advice.meaning.kind).toBe("open-1nt");
    expect(callLines("en", advice).join(" ")).toContain("15–17");
    expect(callLines("zh", advice).join(" ")).toContain("15–17");
  });

  it("names Stayman, transfers and raises", () => {
    const afterOneNotrump = auctionOf("N", [bid(1, "NT"), P]);
    const stayman = adviseCall("S", cards("KS JS 7S 2S QH JH 4H 3H 5D 2D AC 6C 3C"), afterOneNotrump, NV);
    expect(stayman.call).toEqual(bid(2, "C"));
    expect(stayman.meaning.kind).toBe("stayman");
    const transfer = adviseCall("S", cards("KS JS 7S 5S 2S 9H 4H 5D 3D 2D 8C 6C 3C"), afterOneNotrump, NV);
    expect(transfer.call).toEqual(bid(2, "H"));
    expect(transfer.meaning).toEqual({ kind: "transfer", suit: "S" });

    const afterOneHeart = auctionOf("N", [bid(1, "H"), P]);
    const raise = adviseCall("S", cards("9S 7S 2S KH 9H 4H 3H QD 5D 2D AC 6C 3C"), afterOneHeart, NV);
    expect(raise.call).toEqual(bid(2, "H"));
    expect(raise.meaning).toEqual({ kind: "raise", suit: "H" });
  });
});

describe("the coach's card", () => {
  it("plays the card the robots would, and reports the analysis behind it", () => {
    const deal = board(1, 1, 10)!;
    const view = playerView(deal.play);
    const advice = advisePlay(view, null, null);
    expect(cardKey(advice.card)).toBe(cardKey(chooseCardBySampling(view)));
    expect(advice.source).toBe("analysis");
    expect(advice.layouts).toBeGreaterThanOrEqual(4);
    expect(advice.chosen).not.toBeNull();
    expect(advice.chosen!.success).toBeGreaterThanOrEqual(advice.nextBest?.success ?? 0);
    expect(playLines("en", advice).join(" ")).toMatch(/solved each one/);
  });

  it("leaves the early tricks to the rules, and says so", () => {
    const deal = board(4, 3, 2)!;
    const view = playerView(deal.play);
    const advice = advisePlay(view, deal.auction, NV);
    expect(advice.source).toBe("rules");
    expect(advice.chosen).toBeNull();
    expect(playLines("en", advice).join(" ")).toMatch(/card-play rules/);
  });

  it("knows a ruff from a discard, and who has shown out", () => {
    const position = (south: string) => {
      const hands: Record<Seat, Card[]> = {
        N: cards("2H 9D 8D"),
        E: cards("3H 7D 6D"),
        S: cards(south),
        W: cards("AH KH QH"),
      };
      // One spade by West: North leads a heart, dummy follows, and South has none.
      let play = startPlay({ level: 1, strain: "S", declarer: "W", multiplier: 1 }, hands);
      play = applyPlay(play, hands.N[0]!);
      return applyPlay(play, hands.E[0]!);
    };
    const ruffing = position("5S 4S 3S");
    const ruff = advisePlay(playerView(ruffing), null, null);
    expect(ruff.role).toBe("ruff");
    expect(advisePlay(playerView(position("2C 3C 4C")), null, null).role).toBe("discard");

    const after = applyPlay(ruffing, ruff.card);
    const declarer = advisePlay(playerView(after), null, null);
    expect(declarer.declaring).toBe(true);
    expect(declarer.voids).toEqual([{ seat: "S", suit: "H" }]);
    // A three-card ending: the other spades were never dealt, so they count as unseen.
    expect(declarer.hiddenTrumps).toBe(12);
  });
});

describe("what Gemini is told", () => {
  it("carries the player's own hand and dummy, never a hidden hand", () => {
    for (const trick of [2, 6, 11]) {
      const deal = board(2, 5, trick);
      if (!deal) continue;
      const view = playerView(deal.play);
      const advice = advisePlay(view, deal.auction, NV);
      const prompt = playPrompt("en", view, deal.auction, NV, advice);
      for (const seat of SEATS) {
        const shown = handDiagram(deal.play.hands[seat]).join("  ");
        if (view.hands[seat]) expect(prompt).toContain(shown);
        else expect(prompt).not.toContain(shown);
      }
      expect(prompt).toContain("Hidden from the player");
      expect(prompt).toContain(`Baize suggests: `);
    }
  });

  it("explains a call from South's hand and the auction alone", () => {
    const hand = cards("AS KS 7S 2S AH 9H 4H KD QD 5D 8C 6C 3C");
    const auction = createAuction("S");
    const advice = adviseCall("S", hand, auction, NV);
    const prompt = callPrompt("zh", hand, auction, NV, advice);
    expect(prompt).toContain(handDiagram(hand).join("  "));
    expect(prompt).toContain("Simplified Chinese");
    expect(prompt).toContain("Baize suggests: 1NT");
  });
});

describe("the AI client", () => {
  afterEach(() => vi.unstubAllGlobals());

  const reply = (status: number, body: unknown) =>
    Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
  const settings = (patch: Partial<AiSettings>): AiSettings => ({ ...defaultAiSettings(), ...patch });

  it("goes through the relay by default, or straight to the provider without one", () => {
    expect(apiBase(settings({}))).toBe("https://economy.companyresearch.org/proxy/gemini/v1beta");
    expect(apiBase(settings({ relay: "" }))).toBe("https://generativelanguage.googleapis.com/v1beta");
    expect(apiBase(settings({ provider: "deepseek", relay: "https://relay.example/" }))).toBe("https://relay.example/proxy/deepseek/v1");
    expect(apiBase(settings({ provider: "openrouter", relay: "" }))).toBe("https://openrouter.ai/api/v1");
    expect(apiBase(settings({ provider: "custom", baseUrl: "https://my.host/v1/" }))).toBe("https://my.host/v1");
  });

  it("sends a Gemini key in a header and returns the answer, without the model's thoughts", async () => {
    const fetch = vi.fn(() =>
      reply(200, { candidates: [{ content: { parts: [{ text: "thinking…", thought: true }, { text: "Lead the king." }] } }] }),
    );
    vi.stubGlobal("fetch", fetch);
    const text = await askAi(settings({ keys: { gemini: "k-123" } }), "Why?");
    expect(text).toBe("Lead the king.");
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://economy.companyresearch.org/proxy/gemini/v1beta/models/gemini-3.8-flash:generateContent");
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("k-123");
    expect(url).not.toContain("k-123");
  });

  it("asks Gemini again without a thinking level for a model that has none, and reports errors", async () => {
    const fetch = vi
      .fn()
      .mockImplementationOnce(() => reply(400, { error: { message: "Thinking level is not supported for this model." } }))
      .mockImplementationOnce(() => reply(200, { candidates: [{ content: { parts: [{ text: "Fine." }] } }] }));
    vi.stubGlobal("fetch", fetch);
    expect(await askAi(settings({ keys: { gemini: "k" }, models: { gemini: "older" } }), "Why?")).toBe("Fine.");
    expect(JSON.parse((fetch.mock.calls[1]![1] as RequestInit).body as string).generationConfig).toBeUndefined();

    vi.stubGlobal("fetch", vi.fn(() => reply(400, { error: { message: "API key not valid." } })));
    await expect(askAi(settings({ keys: { gemini: "bad" } }), "Why?")).rejects.toThrow("API key not valid.");
  });

  it("speaks OpenAI-compatible chat to DeepSeek and the Messages API to Claude", async () => {
    const fetch = vi.fn(() => reply(200, { choices: [{ message: { content: "Draw trumps." } }] }));
    vi.stubGlobal("fetch", fetch);
    expect(await askAi(settings({ provider: "deepseek", keys: { deepseek: "d-1" } }), "Why?")).toBe("Draw trumps.");
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://economy.companyresearch.org/proxy/deepseek/v1/chat/completions");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer d-1");
    expect(JSON.parse(init.body as string).model).toBe("deepseek-chat");

    const claude = vi.fn(() => reply(200, { content: [{ type: "text", text: "Duck once." }] }));
    vi.stubGlobal("fetch", claude);
    expect(await askAi(settings({ provider: "anthropic", relay: "", keys: { anthropic: "a-1" } }), "Why?")).toBe("Duck once.");
    const [claudeUrl, claudeInit] = claude.mock.calls[0] as unknown as [string, RequestInit];
    expect(claudeUrl).toBe("https://api.anthropic.com/v1/messages");
    expect((claudeInit.headers as Record<string, string>)["x-api-key"]).toBe("a-1");
  });

  it("needs a model where the provider has no default", async () => {
    vi.stubGlobal("fetch", vi.fn());
    await expect(askAi(settings({ provider: "openai", keys: { openai: "o" } }), "Why?")).rejects.toThrow("Choose a model first");
  });

  it("lists Gemini's text models when checking a key", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        reply(200, {
          models: [
            { name: "models/gemini-3.8-flash", supportedGenerationMethods: ["generateContent"] },
            { name: "models/text-embedding-004", supportedGenerationMethods: ["embedContent"] },
            { name: "models/gemini-4-carbon", supportedGenerationMethods: ["generateContent"] },
            { name: "models/gemini-3.8-flash-tts", supportedGenerationMethods: ["generateContent"] },
            { name: "models/gemini-3.1-flash-image", supportedGenerationMethods: ["generateContent"] },
            { name: "models/gemini-4-live", supportedGenerationMethods: ["bidiGenerateContent"] },
          ],
        }),
      ),
    );
    expect(await listModels(settings({ keys: { gemini: "k" } }))).toEqual(["gemini-3.8-flash", "gemini-4-carbon"]);
  });

  it("keeps a key saved by the first version", () => {
    const store = new Map<string, string>([["baize-gemini-key", "old-key"]]);
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    });
    const loaded = loadAiSettings();
    expect(loaded.provider).toBe("gemini");
    expect(loaded.keys.gemini).toBe("old-key");
  });

  it("orders models for the picker: default first, newest next, previews after stable", () => {
    const listed = ["gemini-2.5-flash", "gemini-3.8-pro-preview", "gemini-3.8-pro", "gemini-3.8-flash", "gemini-flash-latest", "gemini-2.5-pro"];
    expect(modelChoices(listed, "gemini-3.8-flash", "gemini-3.8-flash")).toEqual([
      "gemini-3.8-flash",
      "gemini-3.8-pro",
      "gemini-3.8-pro-preview",
      "gemini-2.5-flash",
      "gemini-2.5-pro",
      "gemini-flash-latest",
    ]);
    // A saved pick the provider no longer lists stays, at the top, so it isn't silently replaced.
    expect(modelChoices(listed, "gemini-1.5-pro", "gemini-3.8-flash")[0]).toBe("gemini-1.5-pro");
    expect(modelChoices(["b", "a", "a"], "", "")).toEqual(["a", "b"]);
  });

  it("keeps each provider's model list in the browser", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    });
    expect(loadModelList("gemini")).toEqual([]);
    saveModelList("gemini", ["gemini-3.8-flash", "gemini-3.8-pro"]);
    saveModelList("deepseek", ["deepseek-chat"]);
    expect(loadModelList("gemini")).toEqual(["gemini-3.8-flash", "gemini-3.8-pro"]);
    expect(loadModelList("deepseek")).toEqual(["deepseek-chat"]);
    saveModelList("gemini", []);
    expect(loadModelList("gemini")).toEqual([]);
    saveModelList("deepseek", []);
    expect(store.has("baize-ai-models")).toBe(false);
    store.set("baize-ai-models", "not json");
    expect(loadModelList("gemini")).toEqual([]);
  });
});

describe("follow-up questions to the coach", () => {
  afterEach(() => vi.unstubAllGlobals());

  const hand = cards("AS KS 7S 2S AH 9H 4H KD QD 5D 8C 6C 3C");

  it("tells the coach what the robots' calls mean, from the auction alone", () => {
    const opening = bid(1, "H");
    const whys = emptyWhyLog();
    whys.calls[0] = explainCall("W", opening, createAuction("W"));
    const auction = auctionOf("W", [opening, P, P]);
    const prompt = callPrompt("en", hand, auction, NV, adviseCall("S", hand, auction, NV), whys);
    expect(prompt).toMatch(/West 1♥ \(robot's meaning: [^)]*hearts/);
    expect(prompt).toMatch(/East Pass$/m);
  });

  it("sends the same view of the table, the first answer and earlier questions, in the player's language", () => {
    const explanation = {
      stamp: "bid:0",
      state: "done" as const,
      text: "Open 1NT.",
      context: "The table as South sees it.",
      turns: [{ question: "Why not 1♠?", answer: "Only four spades." }],
    };
    const messages = followUpMessages(explanation, "What if I had 18 points?", "zh");
    expect(messages.map(({ role }) => role)).toEqual(["user", "coach", "user", "coach", "user"]);
    expect(messages[0]!.text).toBe("The table as South sees it.");
    expect(messages[1]!.text).toBe("Open 1NT.");
    expect(messages[4]!.text).toContain("What if I had 18 points?");
    expect(messages[4]!.text).toContain("Simplified Chinese");
    expect(messages[4]!.text).toContain("never claim to know a hidden card");
    expect(followUpMessages(explanation, "x".repeat(MAX_QUESTION + 50), "en")[4]!.text).not.toContain("x".repeat(MAX_QUESTION + 1));
    expect(followUpsLeft(explanation)).toBe(MAX_FOLLOW_UPS - 1);
  });

  it("passes the conversation in each provider's own roles", async () => {
    const messages = [
      { role: "user" as const, text: "Table" },
      { role: "coach" as const, text: "Open 1NT." },
      { role: "user" as const, text: "Why?" },
    ];
    const gemini = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "Balanced." }] } }] }), { status: 200 })));
    vi.stubGlobal("fetch", gemini);
    expect(await askAiChat({ ...defaultAiSettings(), keys: { gemini: "k" } }, messages)).toBe("Balanced.");
    const sent = JSON.parse((gemini.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(sent.contents.map((entry: { role: string }) => entry.role)).toEqual(["user", "model", "user"]);

    const claude = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ content: [{ type: "text", text: "Balanced." }] }), { status: 200 })));
    vi.stubGlobal("fetch", claude);
    await askAiChat({ ...defaultAiSettings(), provider: "anthropic", keys: { anthropic: "k" } }, messages);
    const body = JSON.parse((claude.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(body.messages).toEqual([
      { role: "user", content: "Table" },
      { role: "assistant", content: "Open 1NT." },
      { role: "user", content: "Why?" },
    ]);
  });
});
