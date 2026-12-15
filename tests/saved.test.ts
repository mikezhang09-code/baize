import { describe, expect, it } from "vitest";
import { newRubber } from "../src/engine/rubber";
import { clearRubber, loadRubber, saveRubber } from "../src/ui/saved";

function memoryStore() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
    data,
  };
}

describe("saved rubber", () => {
  it("brings back the score after a reload", () => {
    const store = memoryStore();
    const rubber = { ...newRubber(42), dealNumber: 3, nsGames: 1, below: { NS: 0, EW: 60 } };
    const history = [{ deal: 1, dealer: "N" as const, text: "4♠ made", ns: 420, ew: 0, game: true }];
    saveRubber({ seed: 42, rubber, history }, store);
    expect(loadRubber(store)).toEqual({ seed: 42, rubber, history });
  });

  it("forgets a finished or abandoned rubber", () => {
    const store = memoryStore();
    saveRubber({ seed: 7, rubber: newRubber(7), history: [] }, store);
    saveRubber({ seed: 7, rubber: { ...newRubber(7), rubberOver: true }, history: [] }, store);
    expect(loadRubber(store)).toBeNull();
    saveRubber({ seed: 7, rubber: newRubber(7), history: [] }, store);
    clearRubber(store);
    expect(loadRubber(store)).toBeNull();
  });

  it("ignores damaged data and missing storage", () => {
    const store = memoryStore();
    store.setItem("baize-rubber", "{not json");
    expect(loadRubber(store)).toBeNull();
    store.setItem("baize-rubber", JSON.stringify({ seed: 1, rubber: { dealer: "X" }, history: [] }));
    expect(loadRubber(store)).toBeNull();
    expect(loadRubber(null)).toBeNull();
    expect(() => saveRubber({ seed: 1, rubber: newRubber(1), history: [] }, null)).not.toThrow();
  });
});
