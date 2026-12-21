/**
 * Cloudflare Worker in front of https://baize.companyresearch.org (route
 * baize.companyresearch.org/*). Deployed by "Put the waking page in front of the table
 * server" (.github/workflows/wake-worker.yml).
 *
 * - When the game server answers, every request passes straight through, Server-Sent
 *   Events and WebSocket upgrades included.
 * - When it does not (the Prized box is paused, so the tunnel has no connector, or the
 *   server is still starting), a page asks "Start the game server". Pressing it asks
 *   Prized to wake the box; the page then waits for the game and reloads by itself.
 *   A plain visit never wakes the box, so bots and link previews don't keep it up.
 * - A game action (POST /api/...) while the server is down wakes the box too, since only
 *   a real player's page sends one, and answers 503 so the page retries. It counts only
 *   from the server's own page or from GAME_ORIGINS (the GitHub Pages game, whose table
 *   links can name this server).
 *
 * - With ORIGIN_URL set (the Cloud Run service's https://….run.app address), every
 *   request goes to Cloud Run first, which starts by itself in a second or two. The
 *   Prized box is the fallback: when Cloud Run doesn't answer (it fails, times out or
 *   answers an error page of its own), the request goes to the box as above, start page
 *   included. A table lives on one server, so a request for a table Cloud Run doesn't
 *   know also asks the box, if it is running, before answering "no such table".
 *   Unset, the address goes to the Prized box alone.
 *
 * Bindings: PRIZED_API_KEY (secret), PRIZED_BOX (box name, default dragonfruit),
 * GAME_ORIGINS (space-separated, default the GitHub Pages site), ORIGIN_URL (optional).
 * The key never reaches the browser.
 */

const PRIZED = "https://api.prized.dev/api/v1";
export const START_PATH = "/__wake/start";
/** How long one wake request covers before another reaches Prized. */
const WAKE_COOLDOWN_SECONDS = 30;
/** Last wake per Worker instance; the edge cache below covers other instances. */
let lastWakeAt = 0;
/** How long a page load waits for the game server's first answer. */
const HEADER_TIMEOUT_MS = 20000;

/** Did Cloudflare, not the game server, answer? (530 = tunnel has no connector.) */
export function serverIsDown(response) {
  if (!response) return true;
  const status = response.status;
  if (status === 530 || (status >= 520 && status <= 527)) return true;
  if (status === 502 || status === 503 || status === 504) {
    // The game server answers its own errors in JSON ("too many tables").
    const type = response.headers.get("content-type") ?? "";
    return !type.includes("application/json");
  }
  return false;
}

/** The game server's own CORS answer, so pages on GitHub Pages can read our 503s. */
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "Content-Type",
  "access-control-max-age": "86400",
};
const DEFAULT_GAME_ORIGINS = "https://mikezhang09-code.github.io";

function json(body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra },
  });
}

async function prized(env, method, path) {
  const response = await fetch(`${PRIZED}${path}`, {
    method,
    headers: { Authorization: `Bearer ${env.PRIZED_API_KEY}`, Accept: "application/json" },
  });
  let data = null;
  try {
    data = await response.json();
  } catch {
    /* not JSON */
  }
  return { status: response.status, data };
}

function stateOf(box) {
  return box?.observedState ?? box?.state ?? "unknown";
}

/**
 * Ask Prized to wake the box unless it is running or a wake was asked for in the last
 * WAKE_COOLDOWN_SECONDS. Answers { state } with the box's state as Prized reported it,
 * or "waking" when it asked for a wake.
 */
export async function wakeBox(env, now = Date.now()) {
  if (!env.PRIZED_API_KEY) return { state: "unknown", error: "no key" };
  const marker = new Request("https://baize-wake.internal/last-wake");
  const cache = globalThis.caches?.default;
  if (now - lastWakeAt < WAKE_COOLDOWN_SECONDS * 1000) return { state: "waking", recent: true };
  if (cache && (await cache.match(marker))) return { state: "waking", recent: true };

  const name = env.PRIZED_BOX || "dragonfruit";
  const list = await prized(env, "GET", "/boxes?live=1");
  if (list.status !== 200) return { state: "unknown", error: `boxes ${list.status}` };
  const boxes = Array.isArray(list.data) ? list.data : list.data?.boxes ?? list.data?.data ?? [];
  // A key limited to one box lists just that box.
  const box = boxes.find((b) => b.name === name || b.id === name || b.slug === name) ?? (boxes.length === 1 ? boxes[0] : undefined);
  if (!box) return { state: "unknown", error: "box not found" };
  const state = stateOf(box);
  if (state === "running") return { state };

  lastWakeAt = now;
  if (cache) {
    await cache.put(marker, new Response("1", { headers: { "cache-control": `max-age=${WAKE_COOLDOWN_SECONDS}` } }));
  }
  const woke = await prized(env, "POST", `/boxes/${encodeURIComponent(box.id)}/wake`);
  if (woke.status >= 300) {
    lastWakeAt = 0;
    if (cache) await cache.delete(marker);
    return { state, error: `wake ${woke.status}` };
  }
  return { state: "waking", was: state };
}

function sameOrigin(request) {
  const origin = request.headers.get("origin");
  return origin !== null && origin === new URL(request.url).origin;
}

/** A page of the game: the server's own, or one of GAME_ORIGINS. */
export function fromGamePage(request, env) {
  if (sameOrigin(request)) return true;
  const origin = request.headers.get("origin");
  const allowed = (env.GAME_ORIGINS ?? DEFAULT_GAME_ORIGINS).split(/\s+/).filter(Boolean);
  return origin !== null && allowed.includes(origin);
}

/** The Cloud Run address to send everything to, or null to use the Prized box. */
export function cloudOrigin(env) {
  const raw = (env.ORIGIN_URL ?? "").trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" ? url.origin : null;
  } catch {
    return null;
  }
}

/** Cloud Run's own refusals (429 when its one instance is full) count as down, like 5xx pages. */
export function cloudIsDown(response) {
  if (!response) return true;
  if (response.status === 429) return !(response.headers.get("content-type") ?? "").includes("application/json");
  return serverIsDown(response);
}

/** Paths that name a table, which lives on one server only. */
const TABLE_PATH = /^\/api\/tables\/[a-z0-9]{4,32}\//;

/** A fetch that gives up on headers after ms; a stream keeps flowing once its headers came. */
async function fetchWithin(request, ms, init = {}) {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), ms);
  try {
    return await fetch(request, { ...init, signal: abort.signal });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Ask Cloud Run. Answers its response, or null when it is down so the caller falls back
 * to the box. Reads give up after HEADER_TIMEOUT_MS. An action that falls back can't count
 * twice: the box doesn't know Cloud Run's tables, and a new table there is just a spare.
 */
export async function proxyTo(origin, request) {
  const url = new URL(request.url);
  const forwarded = new Request(new URL(url.pathname + url.search, origin), request);
  forwarded.headers.set("x-forwarded-host", url.host);
  const read = request.method === "GET" || request.method === "HEAD";
  const response = read ? await fetchWithin(forwarded, HEADER_TIMEOUT_MS, { redirect: "manual" }) : await fetch(forwarded, { redirect: "manual" }).catch(() => null);
  return cloudIsDown(response) ? null : response;
}

/** Cloud Run answered "no such table" for a table path. */
async function unknownTable(response, url) {
  if (response.status !== 404 || !TABLE_PATH.test(url.pathname)) return false;
  const body = await response.clone().json().catch(() => null);
  return body?.error === "no such table";
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const origin = cloudOrigin(env);
    if (origin && url.pathname !== START_PATH) {
      // Bodies can be read once: Cloud Run gets a copy, the box keeps the original.
      const cloud = await proxyTo(origin, request.clone());
      if (cloud && !(await unknownTable(cloud, url))) return cloud;
      if (cloud) {
        // A table made on the box while Cloud Run was down: ask the box if it is up, never wake it.
        const box = await fetchWithin(request, 5000);
        if (!serverIsDown(box) && box.status !== 404) return box;
        return cloud;
      }
      // Cloud Run is down: carry on to the box below.
    }

    if (url.pathname === START_PATH) {
      if (request.method !== "POST") return json({ error: "use POST" }, 405, { allow: "POST" });
      if (!sameOrigin(request)) return json({ error: "start the server from its own page" }, 403);
      try {
        return json(await wakeBox(env));
      } catch (error) {
        return json({ state: "unknown", error: String(error) }, 502);
      }
    }

    let response = null;
    // A box that has just paused can leave the tunnel looking connected for a while, so
    // a page load gives up after HEADER_TIMEOUT_MS. Only reads: an action that times out
    // might still have reached the game.
    const read = request.method === "GET" || request.method === "HEAD";
    const abort = read ? new AbortController() : null;
    const timer = abort ? setTimeout(() => abort.abort(), HEADER_TIMEOUT_MS) : null;
    try {
      response = await fetch(request, abort ? { signal: abort.signal } : undefined);
    } catch {
      response = null;
    } finally {
      if (timer) clearTimeout(timer);
    }
    if (!serverIsDown(response)) return response;

    if (url.pathname.startsWith("/api/")) {
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
      if (request.method === "POST" && fromGamePage(request, env)) ctx.waitUntil(wakeBox(env).catch(() => {}));
      return json({ error: "waking", message: "The game server is resting. Open the page to start it." }, 503, { ...CORS, "retry-after": "5" });
    }
    if (request.method === "GET" || request.method === "HEAD") {
      return new Response(request.method === "HEAD" ? null : WAKING_PAGE, {
        status: 503,
        headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "retry-after": "10", "x-robots-tag": "noindex" },
      });
    }
    return new Response("The game server is resting.", { status: 503, headers: { "cache-control": "no-store", "retry-after": "10" } });
  },
};

export const WAKING_PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Baize · game server</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; font: 17px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; background: #0f5132; color: #f4f1e8; }
  main { max-width: 26rem; padding: 2rem 1.5rem; text-align: center; }
  h1 { font-size: 1.6rem; margin: 0 0 .5rem; }
  p { margin: .5rem 0 1.25rem; opacity: .92; }
  button { font: inherit; font-weight: 600; padding: .8rem 1.6rem; border: 0; border-radius: .6rem; background: #f4f1e8; color: #0f5132; cursor: pointer; }
  button[disabled] { opacity: .6; cursor: default; }
  .small { font-size: .85rem; opacity: .75; }
</style>
</head>
<body>
<main>
  <h1 id="title">The game server is resting</h1>
  <p id="text">It sleeps when nobody is playing. Start it and this page opens the game once it is ready, usually within a minute.</p>
  <button id="start" type="button">Start the game server</button>
  <p class="small" id="note"></p>
</main>
<script>
(() => {
  const zh = /^zh/i.test(navigator.language || "");
  const t = zh ? {
    title: "游戏服务器正在休息", text: "没人玩时它会休眠。启动后，准备好就会自动打开游戏，通常不到一分钟。",
    start: "启动游戏服务器", waking: "游戏服务器正在启动，请稍候…", wakingText: "准备好后本页会自动打开游戏。",
    slow: "比平时慢一些，还在等。", failed: "没能启动服务器。请稍后再试，或告诉牌桌的主人。", retry: "再试一次",
  } : {
    title: "The game server is resting", text: "It sleeps when nobody is playing. Start it and this page opens the game once it is ready, usually within a minute.",
    start: "Start the game server", waking: "The game server is waking up, one moment…", wakingText: "This page opens the game by itself once it is ready.",
    slow: "Taking longer than usual, still waiting.", failed: "The server didn't start. Try again in a little while, or tell whoever runs the table.", retry: "Try again",
  };
  const $ = (id) => document.getElementById(id);
  const button = $("start");
  if (zh) document.documentElement.lang = "zh";
  $("title").textContent = t.title; $("text").textContent = t.text; button.textContent = t.start;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function ready() {
    try { const r = await fetch("/api/health", { cache: "no-store" }); return r.ok; } catch { return false; }
  }
  async function start() {
    button.disabled = true;
    $("title").textContent = t.waking; $("text").textContent = t.wakingText; $("note").textContent = "";
    let asked = 0;
    const began = Date.now();
    while (Date.now() - began < 6 * 60 * 1000) {
      if (Date.now() - asked > 45000) {
        asked = Date.now();
        try { await fetch("${START_PATH}", { method: "POST" }); } catch {}
      }
      if (await ready()) { location.reload(); return; }
      if (Date.now() - began > 90000) $("note").textContent = t.slow;
      await sleep(3000);
    }
    $("title").textContent = t.title; $("text").textContent = t.failed; $("note").textContent = "";
    button.textContent = t.retry; button.disabled = false;
  }
  button.addEventListener("click", start);
  // Someone else may have started it already.
  ready().then((up) => { if (up) location.reload(); });
})();
</script>
</body>
</html>
`;
