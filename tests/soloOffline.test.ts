import { afterAll, describe, expect, it, vi } from "vitest";

// Sound needs a browser; the table only calls it.
vi.mock("../src/audio", () => ({
  tableAudio: new Proxy({}, { get: (_target, key) => (key === "toggleMute" ? () => false : () => undefined) }),
}));

class FakeElement {
  dataset: Record<string, string>;
  tagName = "BUTTON";
  constructor(action: string) {
    this.dataset = { action };
  }
  closest(): FakeElement {
    return this;
  }
}

/**
 * The solo game on GitHub Pages must work with no game server at all: open the page,
 * deal, and let the robots bid, with every network call failing loudly.
 */
describe("solo game without a server", () => {
  const network = vi.fn(() => {
    throw new Error("the solo game must not use the network");
  });
  const store = new Map<string, string>();
  const handlers: Record<string, (event: unknown) => void> = {};
  const root = {
    innerHTML: "",
    addEventListener: (type: string, fn: (event: unknown) => void) => {
      handlers[type] = fn;
    },
    querySelector: () => null,
  };

  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  vi.stubGlobal("fetch", network);
  vi.stubGlobal("EventSource", class {
    constructor() {
      network();
    }
  });
  vi.stubGlobal("Element", FakeElement);
  vi.stubGlobal("HTMLElement", FakeElement);
  vi.stubGlobal("navigator", { language: "en-US" });
  vi.stubGlobal("location", { href: "https://mikezhang09-code.github.io/baize/", hash: "", assign: network });
  vi.stubGlobal("history", { replaceState: network });
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  });
  vi.stubGlobal("window", {
    addEventListener: (type: string, fn: (event: unknown) => void) => {
      handlers[`window:${type}`] = fn;
    },
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
    clearTimeout: (id: number) => clearTimeout(id),
    setInterval: (fn: () => void, ms: number) => setInterval(fn, ms),
    clearInterval: (id: number) => clearInterval(id),
  });

  afterAll(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("deals and lets the robots bid with no game server", async () => {
    const { mount } = await import("../src/ui/table");
    mount(root as unknown as Element);
    expect(root.innerHTML).toContain("data-action=\"friends-open\"");
    handlers.click!({ target: new FakeElement("start") });
    for (let i = 0; i < 40; i++) {
      vi.advanceTimersByTime(1_000);
      // Pass whenever the call is South's; the key does nothing otherwise.
      handlers["window:keydown"]!({ key: "p", target: null, preventDefault: () => undefined });
    }
    expect(root.innerHTML).toContain("class=\"shell");
    // The auction has moved on past the first calls: a contract or calls are on the table.
    expect(root.innerHTML).toMatch(/contract-pill/);
    expect(root.innerHTML).not.toContain("one card at a time");
    expect(store.has("baize-rubber") || [...store.keys()].some((key) => key.includes("rubber"))).toBe(true);
    expect(network).not.toHaveBeenCalled();
  });

  it("goes home mid-rubber and picks the same rubber up again", () => {
    const before = store.get("baize-rubber");
    expect(before).toBeTruthy();
    expect(root.innerHTML).toContain('data-action="home"');
    handlers.click!({ target: new FakeElement("home") });
    // The first page, offering the saved rubber, a new one and play with friends.
    expect(root.innerHTML).not.toContain('class="shell');
    expect(root.innerHTML).toContain('data-action="resume"');
    expect(root.innerHTML).toContain('data-action="friends-open"');
    // Robots waiting to call stay quiet on the first page.
    vi.advanceTimersByTime(5_000);
    expect(root.innerHTML).not.toContain('class="shell');
    expect(store.get("baize-rubber")).toBe(before);
    handlers.click!({ target: new FakeElement("resume") });
    expect(root.innerHTML).toContain('class="shell');
    expect(JSON.parse(store.get("baize-rubber")!).seed).toBe(JSON.parse(before!).seed);
    expect(network).not.toHaveBeenCalled();
  });
});
