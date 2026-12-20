#!/usr/bin/env node
/**
 * Check the waking Worker on the live address. Used by wake-worker.yml.
 *
 *   node deploy/cloudflare/test-wake.mjs            # the address answers (game or start page)
 *   node deploy/cloudflare/test-wake.mjs --paused   # pause the box, then wake it from the page
 *
 * --paused first asks the game server how many players it has and stops if anyone is
 * there, since pausing the box would drop them. Reads PRIZED_API_KEY, PRIZED_BOX and
 * HOSTNAME_PUBLIC; never prints the key.
 */
const host = process.env.HOSTNAME_PUBLIC || "baize.companyresearch.org";
const site = `https://${host}`;
const boxName = process.env.PRIZED_BOX || "dragonfruit";
const key = process.env.PRIZED_API_KEY ?? "";
const API = "https://api.prized.dev/api/v1";
const paused = process.argv.includes("--paused");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const t0 = Date.now();
const at = () => `${((Date.now() - t0) / 1000).toFixed(1)}s`;

function fail(message) {
  console.error(`::error::${message}`);
  process.exit(1);
}

async function prized(method, path) {
  const res = await fetch(`${API}${path}`, { method, headers: { Authorization: `Bearer ${key}` } });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

async function box() {
  const list = await prized("GET", "/boxes?live=1");
  const boxes = Array.isArray(list.data) ? list.data : list.data?.boxes ?? list.data?.data ?? [];
  const found = boxes.find((b) => b.name === boxName || b.id === boxName) ?? (boxes.length === 1 ? boxes[0] : undefined);
  if (!found) fail(`Could not read box ${boxName} (${list.status})`);
  return found;
}

async function state(id) {
  const got = await prized("GET", `/boxes/${id}`);
  return got.data?.box?.observedState ?? got.data?.observedState ?? "unknown";
}

async function get(path, init) {
  try {
    const res = await fetch(`${site}${path}`, { redirect: "manual", signal: AbortSignal.timeout(40000), ...init });
    return { status: res.status, type: res.headers.get("content-type") ?? "", text: await res.text() };
  } catch (error) {
    return { status: 0, type: "", text: String(error) };
  }
}

const page = await get("/");
const health = await get("/api/health");
console.log(`${at()} GET / -> ${page.status} ${page.text.includes("Start the game server") ? "(start page)" : "(game page)"}`);
console.log(`${at()} GET /api/health -> ${health.status} ${health.text.slice(0, 120)}`);
if (page.status !== 200 && !(page.status === 503 && page.text.includes("Start the game server"))) fail("The address answered neither the game nor the start page");
if (!paused) process.exit(0);

if (!key) fail("PRIZED_API_KEY is missing");
const b = await box();
console.log(`${at()} Box ${boxName} is ${b.observedState ?? b.state}`);
if (health.status === 200) {
  const players = JSON.parse(health.text).players ?? 0;
  if (players > 0) {
    console.log(`::notice::${players} player(s) on the server, so the box was not paused for the test.`);
    process.exit(0);
  }
}

if ((await state(b.id)) === "running") {
  const res = await prized("POST", `/boxes/${b.id}/suspend`);
  console.log(`${at()} Asked Prized to pause the box: ${res.status}`);
  if (res.status >= 300) fail(`Pause answered ${res.status} ${JSON.stringify(res.data).slice(0, 200)}`);
}
let s = "";
for (let i = 0; i < 60; i++) {
  s = await state(b.id);
  if (s === "suspended") break;
  await sleep(5000);
}
console.log(`${at()} Box is ${s}`);
if (s !== "suspended") fail(`The box did not pause (state ${s})`);

// A visit shows the start page and does not wake the box.
let visit;
for (let i = 0; i < 12; i++) {
  visit = await get("/?table=test1234");
  if (visit.status === 503) break;
  await sleep(5000);
}
console.log(`${at()} Visit while paused -> ${visit.status} ${visit.text.includes("Start the game server") ? "(start page)" : visit.text.slice(0, 120)}`);
if (visit.status !== 503 || !visit.text.includes("Start the game server")) fail("A visit to the paused box did not show the start page");
const api = await get("/api/health");
console.log(`${at()} /api/health while paused -> ${api.status} ${api.text.slice(0, 120)}`);
if (api.status !== 503) fail("The API did not answer 503 while paused");
const stranger = await get("/__wake/start", { method: "POST", headers: { origin: "https://example.com" } });
console.log(`${at()} Start from another site -> ${stranger.status}`);
if (stranger.status !== 403) fail("A start from another site was not refused");
await sleep(10000);
s = await state(b.id);
console.log(`${at()} Box after the visits: ${s}`);
if (s !== "suspended") fail(`Visiting woke the box (state ${s})`);

// Press "Start the game server".
const press = await get("/__wake/start", { method: "POST", headers: { origin: site } });
const pressedAt = Date.now();
console.log(`${at()} Start pressed -> ${press.status} ${press.text}`);
if (press.status !== 200) fail("The start button's request failed");

let up = null;
while (Date.now() - pressedAt < 6 * 60 * 1000) {
  const h = await get("/api/health");
  if (h.status === 200) {
    up = h;
    break;
  }
  await sleep(3000);
}
if (!up) fail(`The game did not answer within 6 minutes of the press (box ${await state(b.id)})`);
console.log(`${at()} Game answered ${((Date.now() - pressedAt) / 1000).toFixed(0)}s after the press: ${up.text}`);
const after = await get("/");
console.log(`${at()} GET / -> ${after.status} ${after.text.includes("Start the game server") ? "(start page)" : "(game page)"}`);
if (after.status !== 200) fail("The game page did not come back");
