import { afterEach, describe, expect, it, vi } from "vitest";
import worker, { START_PATH, WAKING_PAGE, cloudOrigin, fromGamePage, serverIsDown, wakeBox } from "../deploy/cloudflare/wake-worker.mjs";

const HOST = "https://baize.companyresearch.org";
const env = { PRIZED_API_KEY: "test-key", PRIZED_BOX: "dragonfruit" };

type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>;

/** Fake fetch: the origin (game server) and Prized's API. Records every call. */
function fakeNet(origin: Handler, prized: Handler = () => new Response("{}", { status: 404 })) {
  const calls: { url: string; method: string }[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = (input instanceof Request ? input.method : init?.method) ?? "GET";
    calls.push({ url, method });
    if (url.startsWith("https://api.prized.dev/")) return prized(url, init);
    return origin(url, init);
  });
  return calls;
}

function tunnelDown(): Response {
  return new Response("<html>Error 1033</html>", { status: 530, headers: { "content-type": "text/html" } });
}

function prizedBox(state: string, wake = 202): Handler {
  return (url, init) => {
    if (url.includes("/boxes?live=1")) return Response.json([{ id: "box_1", name: "dragonfruit", observedState: state }]);
    if (url.endsWith("/boxes/box_1/wake") && init?.method === "POST") return Response.json({ ok: true }, { status: wake });
    return new Response("{}", { status: 404 });
  };
}

const ctx = () => {
  const waits: Promise<unknown>[] = [];
  return { waits, waitUntil: (p: Promise<unknown>) => void waits.push(p) };
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("waking Worker", () => {
  it("tells Cloudflare's answers apart from the game server's", () => {
    expect(serverIsDown(null)).toBe(true);
    expect(serverIsDown(tunnelDown())).toBe(true);
    expect(serverIsDown(new Response("bad gateway", { status: 502, headers: { "content-type": "text/html" } }))).toBe(true);
    expect(serverIsDown(new Response("x", { status: 522 }))).toBe(true);
    // The game server's own refusals and pages pass through.
    expect(serverIsDown(Response.json({ error: "too many tables" }, { status: 503 }))).toBe(false);
    expect(serverIsDown(new Response("ok"))).toBe(false);
    expect(serverIsDown(Response.json({ error: "no such table" }, { status: 404 }))).toBe(false);
  });

  it("passes everything through while the game server answers, and never calls Prized", async () => {
    const calls = fakeNet(() => new Response("<html>game</html>", { headers: { "content-type": "text/html" } }));
    const res = await worker.fetch(new Request(`${HOST}/?table=abcd2345`), env, ctx());
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("<html>game</html>");
    expect(calls.every((c) => !c.url.includes("prized.dev"))).toBe(true);
  });

  it("shows the start page on a visit while the box sleeps, without waking it", async () => {
    const calls = fakeNet(tunnelDown, prizedBox("suspended"));
    const c = ctx();
    const res = await worker.fetch(new Request(`${HOST}/?table=abcd2345`), env, c);
    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const page = await res.text();
    expect(page).toBe(WAKING_PAGE);
    expect(page).toContain("Start the game server");
    expect(page).not.toContain("test-key");
    expect(c.waits).toHaveLength(0);
    expect(calls.some((c) => c.url.includes("prized.dev"))).toBe(false);
  });

  it("wakes the box when the start button is pressed on its own page", async () => {
    const calls = fakeNet(tunnelDown, prizedBox("suspended"));
    const res = await worker.fetch(new Request(`${HOST}${START_PATH}`, { method: "POST", headers: { origin: HOST } }), env, ctx());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ state: "waking", was: "suspended" });
    const wake = calls.find((c) => c.url.endsWith("/wake"));
    expect(wake?.method).toBe("POST");
    // A second press soon after does not call Prized again.
    const before = calls.length;
    const again = await worker.fetch(new Request(`${HOST}${START_PATH}`, { method: "POST", headers: { origin: HOST } }), env, ctx());
    expect((await again.json()).state).toBe("waking");
    expect(calls.length).toBe(before);
  });

  it("refuses a start from another site or by GET", async () => {
    const calls = fakeNet(tunnelDown, prizedBox("suspended"));
    const other = await worker.fetch(new Request(`${HOST}${START_PATH}`, { method: "POST", headers: { origin: "https://evil.example" } }), env, ctx());
    expect(other.status).toBe(403);
    const none = await worker.fetch(new Request(`${HOST}${START_PATH}`, { method: "POST" }), env, ctx());
    expect(none.status).toBe(403);
    const get = await worker.fetch(new Request(`${HOST}${START_PATH}`), env, ctx());
    expect(get.status).toBe(405);
    expect(calls.some((c) => c.url.includes("prized.dev"))).toBe(false);
  });

  it("answers game requests with a readable 503 and wakes the box only for a player's action", async () => {
    fakeNet(tunnelDown, prizedBox("suspended"));
    const poll = await worker.fetch(new Request(`${HOST}/api/health`), env, ctx());
    expect(poll.status).toBe(503);
    expect(poll.headers.get("access-control-allow-origin")).toBe("*");
    expect((await poll.json()).error).toBe("waking");

    const preflight = await worker.fetch(new Request(`${HOST}/api/tables`, { method: "OPTIONS", headers: { origin: "https://mikezhang09-code.github.io" } }), env, ctx());
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-methods")).toContain("POST");

    const c = ctx();
    const create = await worker.fetch(
      new Request(`${HOST}/api/tables`, { method: "POST", headers: { origin: "https://mikezhang09-code.github.io", "content-type": "application/json" }, body: "{}" }),
      { ...env, PRIZED_BOX: "dragonfruit" },
      c,
    );
    expect(create.status).toBe(503);
    expect(c.waits).toHaveLength(1);
  });

  it("knows which pages are the game's", () => {
    const req = (origin?: string) => new Request(`${HOST}/api/tables`, { method: "POST", headers: origin ? { origin } : {} });
    expect(fromGamePage(req(HOST), env)).toBe(true);
    expect(fromGamePage(req("https://mikezhang09-code.github.io"), env)).toBe(true);
    expect(fromGamePage(req("https://evil.example"), env)).toBe(false);
    expect(fromGamePage(req(), env)).toBe(false);
    expect(fromGamePage(req("https://friend.example"), { ...env, GAME_ORIGINS: "https://friend.example" })).toBe(true);
  });

  it("leaves a running box alone and reports a refused wake", async () => {
    fakeNet(tunnelDown, prizedBox("running"));
    expect(await wakeBox(env, Date.now() + 120_000)).toEqual({ state: "running" });
    fakeNet(tunnelDown, prizedBox("suspended", 403));
    const refused = await wakeBox(env, Date.now() + 240_000);
    expect(refused.error).toBe("wake 403");
    expect(await wakeBox({}, Date.now() + 360_000)).toEqual({ state: "unknown", error: "no key" });
  });
});

describe("waking Worker sending the address to Cloud Run", () => {
  const RUN = "https://baize-abc123-an.a.run.app";
  const cloudEnv = { ...env, ORIGIN_URL: RUN };

  it("reads only an https address, and none means the Prized box", () => {
    expect(cloudOrigin(env)).toBeNull();
    expect(cloudOrigin({ ORIGIN_URL: "" })).toBeNull();
    expect(cloudOrigin({ ORIGIN_URL: "http://plain.example" })).toBeNull();
    expect(cloudOrigin({ ORIGIN_URL: `${RUN}/` })).toBe(RUN);
  });

  /** Fake network: Cloud Run, the box (through the tunnel) and Prized's API. */
  function fakeCloud(cloud: Handler, box: Handler, prized: Handler = () => new Response("{}", { status: 404 })) {
    const seen: { where: string; url: string; method: string; body: string; host: string | null }[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = input instanceof Request ? input : new Request(String(input), init);
      const where = req.url.startsWith(RUN) ? "cloud" : req.url.startsWith("https://api.prized.dev/") ? "prized" : "box";
      seen.push({ where, url: req.url, method: req.method, body: req.method === "POST" ? await req.clone().text() : "", host: req.headers.get("x-forwarded-host") });
      if (where === "cloud") return cloud(req.url, { method: req.method });
      if (where === "prized") return prized(req.url, { method: req.method });
      return box(req.url, { method: req.method });
    });
    return seen;
  }

  it("sends pages, actions and streams to Cloud Run with path and query, and never calls Prized", async () => {
    const seen = fakeCloud(
      (url) => (url.includes("/events") ? new Response("event: view\ndata: {}\n\n", { headers: { "content-type": "text/event-stream" } }) : Response.json({ ok: true })),
      () => new Response("box", { status: 200 }),
    );
    const page = await worker.fetch(new Request(`${HOST}/?table=abcd2345`), cloudEnv, ctx());
    expect(page.status).toBe(200);
    const action = await worker.fetch(
      new Request(`${HOST}/api/tables/abcd2345/action`, { method: "POST", headers: { "content-type": "application/json" }, body: '{"token":"t"}' }),
      cloudEnv,
      ctx(),
    );
    expect(await action.json()).toEqual({ ok: true });
    const stream = await worker.fetch(new Request(`${HOST}/api/tables/abcd2345/events?token=t`), cloudEnv, ctx());
    expect(stream.headers.get("content-type")).toBe("text/event-stream");
    expect(seen.map((s) => s.url)).toEqual([`${RUN}/?table=abcd2345`, `${RUN}/api/tables/abcd2345/action`, `${RUN}/api/tables/abcd2345/events?token=t`]);
    expect(seen[1]!.body).toBe('{"token":"t"}');
    expect(seen.every((s) => s.where === "cloud" && s.host === "baize.companyresearch.org")).toBe(true);
  });

  it("falls back to the box when Cloud Run fails, with the action's body intact", async () => {
    const seen = fakeCloud(
      () => new Response("Service Unavailable", { status: 503, headers: { "content-type": "text/html" } }),
      () => Response.json({ id: "boxtable01", token: "t", seat: "S" }, { status: 201 }),
    );
    const made = await worker.fetch(new Request(`${HOST}/api/tables`, { method: "POST", headers: { "content-type": "application/json" }, body: '{"name":"Mike"}' }), cloudEnv, ctx());
    expect(made.status).toBe(201);
    expect((await made.json()).id).toBe("boxtable01");
    expect(seen.map((s) => s.where)).toEqual(["cloud", "box"]);
    expect(seen[1]!.body).toBe('{"name":"Mike"}');
  });

  it("counts a full instance (429) or no answer at all as down", async () => {
    const seen = fakeCloud(
      () => new Response("Rate exceeded.", { status: 429, headers: { "content-type": "text/plain" } }),
      () => new Response("<html>game</html>", { headers: { "content-type": "text/html" } }),
    );
    const page = await worker.fetch(new Request(`${HOST}/`), cloudEnv, ctx());
    expect(await page.text()).toBe("<html>game</html>");
    expect(seen.map((s) => s.where)).toEqual(["cloud", "box"]);
    vi.unstubAllGlobals();
    const seen2 = fakeCloud(
      () => {
        throw new Error("connection refused");
      },
      () => new Response("<html>game</html>", { headers: { "content-type": "text/html" } }),
    );
    expect((await worker.fetch(new Request(`${HOST}/`), cloudEnv, ctx())).status).toBe(200);
    expect(seen2.map((s) => s.where)).toEqual(["cloud", "box"]);
  });

  it("shows the start page when Cloud Run and the box are both down, and the start button wakes the box", async () => {
    const seen = fakeCloud(() => new Response("bad gateway", { status: 502, headers: { "content-type": "text/html" } }), tunnelDown, prizedBox("suspended"));
    const page = await worker.fetch(new Request(`${HOST}/`), cloudEnv, ctx());
    expect(page.status).toBe(503);
    expect(await page.text()).toBe(WAKING_PAGE);
    const api = await worker.fetch(new Request(`${HOST}/api/tables/abcd2345/view?token=t`), cloudEnv, ctx());
    expect(api.status).toBe(503);
    expect((await api.json()).error).toBe("waking");
    const start = await worker.fetch(new Request(`${HOST}${START_PATH}`, { method: "POST", headers: { origin: HOST } }), cloudEnv, ctx());
    expect((await start.json()).state).toBe("waking");
    expect(seen.some((s) => s.where === "prized" && s.url.endsWith("/wake"))).toBe(true);
  });

  it("passes the game server's own errors through, and looks for a table Cloud Run doesn't know on the box", async () => {
    // The box is up and has the table: its answer wins.
    let seen = fakeCloud(
      () => Response.json({ error: "no such table" }, { status: 404 }),
      () => Response.json({ id: "boxtable01" }),
    );
    const found = await worker.fetch(new Request(`${HOST}/api/tables/boxtable01/seats`), cloudEnv, ctx());
    expect(await found.json()).toEqual({ id: "boxtable01" });
    expect(seen.map((s) => s.where)).toEqual(["cloud", "box"]);
    vi.unstubAllGlobals();
    // The box is asleep: Cloud Run's "no such table" stands and the box is not woken.
    seen = fakeCloud(() => Response.json({ error: "no such table" }, { status: 404 }), tunnelDown, prizedBox("suspended"));
    const gone = await worker.fetch(new Request(`${HOST}/api/tables/gone12345/view?token=t`), cloudEnv, ctx());
    expect(gone.status).toBe(404);
    expect((await gone.json()).error).toBe("no such table");
    expect(seen.some((s) => s.where === "prized")).toBe(false);
    vi.unstubAllGlobals();
    // Other refusals from the game pass straight through without asking the box.
    seen = fakeCloud(() => Response.json({ error: "bad action" }, { status: 400 }), () => new Response("box"));
    const bad = await worker.fetch(new Request(`${HOST}/api/tables/abcd2345/action`, { method: "POST", body: "{}" }), cloudEnv, ctx());
    expect(bad.status).toBe(400);
    expect(seen.map((s) => s.where)).toEqual(["cloud"]);
  });
});
