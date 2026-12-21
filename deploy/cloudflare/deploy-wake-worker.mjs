#!/usr/bin/env node
/**
 * Upload the waking Worker (deploy/cloudflare/wake-worker.mjs) and route
 * HOSTNAME_PUBLIC/* to it. Safe to run again.
 *
 * Reads CLOUDFLARE_API_TOKEN (Workers Scripts: Edit, Workers Routes: Edit, DNS: Edit),
 * CLOUDFLARE_ACCOUNT_ID, PRIZED_API_KEY (stored as a Worker secret), HOSTNAME_PUBLIC,
 * optional PRIZED_BOX, ZONE_ID and WORKER_NAME. It never prints a key.
 * ORIGIN_URL (optional): the Cloud Run service's https address. Set, the main address goes
 * there; empty or "none", it goes to the Prized box with the start page in front.
 * PRIZED_HOSTNAME (default baize-prized.companyresearch.org): the box's own address, which
 * always goes to the box. The Worker is routed on both addresses.
 */
import { readFileSync } from "node:fs";

const CF = "https://api.cloudflare.com/client/v4";
const token = process.env.CLOUDFLARE_API_TOKEN ?? "";
const account = (process.env.CLOUDFLARE_ACCOUNT_ID ?? "").trim();
const hostname = (process.env.HOSTNAME_PUBLIC ?? "baize.companyresearch.org").trim().toLowerCase();
const prizedKey = process.env.PRIZED_API_KEY ?? "";
const box = process.env.PRIZED_BOX || "dragonfruit";
const name = process.env.WORKER_NAME || "baize-wake";
const rawOrigin = (process.env.ORIGIN_URL ?? "").trim().replace(/\/+$/, "");
const originUrl = rawOrigin.toLowerCase() === "none" ? "" : rawOrigin;
const prizedHostname = (process.env.PRIZED_HOSTNAME || "baize-prized.companyresearch.org").trim().toLowerCase();

function fail(message) {
  console.error(`::error::${message}`);
  process.exit(1);
}
if (!token) fail("The CLOUDFLARE_API_TOKEN secret is missing");
if (!account) fail("The CLOUDFLARE_ACCOUNT_ID secret is missing");
if (!prizedKey) fail("The PRIZED_API_KEY secret is missing");
if (originUrl && !/^https:\/\/[a-z0-9.-]+$/i.test(originUrl)) fail("ORIGIN_URL must be an https address with no path");

async function cf(method, path, body, headers = {}) {
  const init = { method, headers: { Authorization: `Bearer ${token}`, ...headers } };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers["Content-Type"] = "application/json";
  }
  const response = await fetch(`${CF}${path}`, init);
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.success === false) {
    const errors = (data.errors ?? []).map((e) => `${e.code} ${e.message}`).join("; ");
    throw new Error(`${method} ${path.replace(account, "<account>")} answered ${response.status}${errors ? `: ${errors}` : ""}`);
  }
  return data;
}

async function zoneId() {
  const given = (process.env.ZONE_ID ?? "").trim();
  if (given) return given;
  const labels = hostname.split(".");
  for (let i = 1; i < labels.length - 1; i++) {
    const zone = labels.slice(i).join(".");
    const data = await cf("GET", `/zones?name=${encodeURIComponent(zone)}`);
    if (data.result?.length) return data.result[0].id;
  }
  fail(`No Cloudflare zone for ${hostname}. Run the workflow by hand with the zone ID.`);
}

try {
  // 1. The script, with the Prized key as a secret binding.
  const code = readFileSync(new URL("./wake-worker.mjs", import.meta.url), "utf8");
  const form = new FormData();
  form.append(
    "metadata",
    new Blob(
      [
        JSON.stringify({
          main_module: "wake-worker.mjs",
          compatibility_date: "2026-12-01",
          bindings: [
            { type: "secret_text", name: "PRIZED_API_KEY", text: prizedKey },
            { type: "plain_text", name: "PRIZED_BOX", text: box },
            { type: "plain_text", name: "PRIZED_HOSTNAME", text: prizedHostname },
            ...(originUrl ? [{ type: "plain_text", name: "ORIGIN_URL", text: originUrl }] : []),
          ],
        }),
      ],
      { type: "application/json" },
    ),
  );
  form.append("wake-worker.mjs", new Blob([code], { type: "application/javascript+module" }), "wake-worker.mjs");
  await cf("PUT", `/accounts/${account}/workers/scripts/${name}`, form);
  console.log(`Worker ${name} uploaded: ${hostname} -> ${originUrl || `the Prized box ${box}`}, ${prizedHostname} -> the Prized box ${box}`);

  // 2. No public workers.dev address: the Worker only answers on the game's hostname.
  try {
    await cf("POST", `/accounts/${account}/workers/scripts/${name}/subdomain`, { enabled: false, previews_enabled: false });
    console.log("workers.dev address off");
  } catch (error) {
    console.log(`::warning::Could not turn off the workers.dev address (${error.message})`);
  }

  // 3. The routes: the main address and the box's own one.
  const zone = await zoneId();
  const routes = (await cf("GET", `/zones/${zone}/workers/routes`)).result ?? [];
  for (const host of [hostname, prizedHostname]) {
    const pattern = `${host}/*`;
    const existing = routes.find((r) => r.pattern === pattern);
    if (!existing) {
      await cf("POST", `/zones/${zone}/workers/routes`, { pattern, script: name });
      console.log(`Route ${pattern} -> ${name} created`);
    } else if (existing.script !== name) {
      fail(`Route ${pattern} already runs another Worker (${existing.script || "none"}). Remove it, then run this again.`);
    } else console.log(`Route ${pattern} -> ${name} already set`);
  }
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
