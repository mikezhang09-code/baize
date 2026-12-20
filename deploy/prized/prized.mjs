#!/usr/bin/env node
/**
 * A small client for one Prized box, used by the "Deploy the table server to Prized"
 * workflow. It reads the API key from PRIZED_API_KEY and the box name from PRIZED_BOX,
 * and never prints the key.
 *
 *   node deploy/prized/prized.mjs wake
 *   node deploy/prized/prized.mjs exec '<shell command>' [timeoutSeconds]
 *   node deploy/prized/prized.mjs upload <local file> <path on the box>
 *   node deploy/prized/prized.mjs put-file <local file> <path on the box>
 *
 * Paths on the box are relative to the box user's home. `exec` prints the command's
 * output and exits with its exit code. `put-file` is for small private files, such as
 * the tunnel token: its contents go in the request body, never on a command line.
 */
import { readFileSync } from "node:fs";

const API = "https://api.prized.dev/api/v1";
const key = process.env.PRIZED_API_KEY ?? "";
const box = process.env.PRIZED_BOX ?? "dragonfruit";
if (!key) {
  console.error("PRIZED_API_KEY is not set");
  process.exit(2);
}
const auth = { Authorization: `Bearer ${key}` };

async function call(method, url, body, headers = {}) {
  const init = { method, headers: { ...auth, ...headers }, redirect: "error" };
  if (body !== undefined) {
    if (Buffer.isBuffer(body)) init.body = body;
    else {
      init.body = JSON.stringify(body);
      init.headers["Content-Type"] = "application/json";
    }
  }
  const response = await fetch(url, init);
  const text = await response.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { status: response.status, data, text, retryAfter: response.headers.get("retry-after") };
}

function explain(res) {
  const err = res.data?.error;
  if (err && typeof err === "object") return `${res.status} ${err.code}: ${err.message ?? ""}`;
  if (typeof err === "string") return `${res.status} ${err}${res.data?.message ? `: ${res.data.message}` : ""}`;
  return `${res.status} ${res.text.slice(0, 300)}`;
}

let edgeBase = null;
async function edge() {
  if (edgeBase) return edgeBase;
  const me = await call("GET", `${API}/me`);
  if (me.status !== 200) throw new Error(`Prized /me answered ${explain(me)}`);
  const url = me.data?.edge?.url;
  if (!url) throw new Error("Prized /me gave no edge address");
  edgeBase = `${url.replace(/\/+$/, "")}/v1/box/${encodeURIComponent(box)}`;
  return edgeBase;
}

async function boxRecord() {
  const list = await call("GET", `${API}/boxes?live=1`);
  if (list.status !== 200) return { error: explain(list) };
  const boxes = Array.isArray(list.data) ? list.data : list.data?.boxes ?? list.data?.data ?? [];
  // A key limited to one box lists just that box, whatever its record calls the name.
  const found = boxes.find((b) => b.name === box || b.id === box || b.slug === box) ?? (boxes.length === 1 ? boxes[0] : undefined);
  return found ? { box: found } : { error: `no box named ${box} among ${boxes.length}` };
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function wake() {
  const found = await boxRecord();
  if (!found.box) {
    // A key limited to some boxes may not list them; the first command wakes the box instead.
    console.log(`Could not read the box's state (${found.error}); the first command will wake it.`);
    return;
  }
  const id = found.box.id;
  let state = found.box.observedState ?? found.box.state;
  console.log(`Box ${box} is ${state}`);
  console.log(`Auto-pause: ${JSON.stringify(found.box.autoPauseMin ?? found.box.autoPause ?? "unknown")}`);
  if (state === "running") return;
  const res = await call("POST", `${API}/boxes/${id}/wake`);
  if (res.status >= 300) console.log(`Wake answered ${explain(res)}`);
  for (let i = 0; i < 60; i++) {
    await sleep(5000);
    const got = await call("GET", `${API}/boxes/${id}`);
    state = got.data?.box?.observedState ?? got.data?.observedState;
    if (state === "running") {
      console.log(`Box ${box} is running`);
      return;
    }
  }
  throw new Error(`Box ${box} did not wake (last state ${state})`);
}

async function withRetry(task) {
  for (let i = 0; ; i++) {
    const res = await task();
    if ((res.status === 429 || res.status === 502 || res.status >= 503) && i < 5) {
      await sleep(Number(res.retryAfter) > 0 ? Number(res.retryAfter) * 1000 : 5000);
      continue;
    }
    return res;
  }
}

async function exec(command, timeoutSeconds = 120) {
  const base = await edge();
  const res = await withRetry(() => call("POST", `${base}/exec`, { command, timeoutSeconds: Number(timeoutSeconds) }));
  if (res.status !== 200 || res.data?.ok === false) throw new Error(`exec answered ${explain(res)}`);
  const out = res.data.result ?? res.data;
  if (out.stdout) process.stdout.write(out.stdout.endsWith("\n") ? out.stdout : `${out.stdout}\n`);
  if (out.stderr) process.stderr.write(out.stderr.endsWith("\n") ? out.stderr : `${out.stderr}\n`);
  if (out.timedOut) {
    console.error(`The command ran past ${timeoutSeconds}s`);
    return 124;
  }
  return Number(out.exitCode ?? 1);
}

async function upload(local, remote) {
  const base = await edge();
  const body = readFileSync(local);
  const res = await withRetry(() => call("PUT", `${base}/upload?path=${encodeURIComponent(remote)}`, body, { "Content-Type": "application/octet-stream" }));
  if (res.status >= 300 || res.data?.ok === false) throw new Error(`upload answered ${explain(res)}`);
  console.log(`Uploaded ${body.length} bytes to ${remote}`);
}

async function putFile(local, remote) {
  const base = await edge();
  const content = readFileSync(local, "utf8");
  const res = await withRetry(() => call("PUT", `${base}/files`, { path: remote, content }));
  if (res.status >= 300 || res.data?.ok === false) throw new Error(`file write answered ${explain(res)}`);
  console.log(`Wrote ${remote}`);
}

const [cmd, ...args] = process.argv.slice(2);
try {
  if (cmd === "wake") await wake();
  else if (cmd === "exec") process.exitCode = await exec(args[0], args[1] ?? 120);
  else if (cmd === "upload") await upload(args[0], args[1]);
  else if (cmd === "put-file") await putFile(args[0], args[1]);
  else {
    console.error("usage: prized.mjs wake | exec <command> [timeout] | upload <file> <path> | put-file <file> <path>");
    process.exitCode = 2;
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
