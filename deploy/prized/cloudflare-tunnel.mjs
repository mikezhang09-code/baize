#!/usr/bin/env node
/**
 * Make sure a Cloudflare Tunnel named "baize" exists, sends HOSTNAME (and each of
 * EXTRA_HOSTNAMES, space-separated) to the game server on the box (http://127.0.0.1:PORT),
 * and that each one's DNS record points at it.
 * Safe to run again: it reuses the tunnel and record it finds.
 *
 * Reads CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID, plus HOSTNAME, PORT, optional
 * ZONE_ID, and TOKEN_FILE: where to write the tunnel's run token (as TUNNEL_TOKEN=…,
 * mode 600) for the box. It never prints either token.
 *
 * It refuses to change a DNS record for HOSTNAME that points anywhere else.
 */
import { writeFileSync } from "node:fs";

const CF = "https://api.cloudflare.com/client/v4";
const token = process.env.CLOUDFLARE_API_TOKEN ?? "";
const account = (process.env.CLOUDFLARE_ACCOUNT_ID ?? "").trim();
const hostname = (process.env.HOSTNAME_PUBLIC ?? "").trim().toLowerCase();
const extra = (process.env.EXTRA_HOSTNAMES ?? "").split(/\s+/).map((h) => h.trim().toLowerCase()).filter((h) => h && h !== hostname);
const hostnames = [hostname, ...extra];
const port = process.env.PORT || "8080";
const tunnelName = process.env.TUNNEL_NAME || "baize";
const tokenFile = process.env.TOKEN_FILE ?? "";

function fail(message) {
  console.error(`::error::${message}`);
  process.exit(1);
}
if (!token) fail("The CLOUDFLARE_API_TOKEN secret is missing");
if (!account) fail("The CLOUDFLARE_ACCOUNT_ID secret is missing");
if (!hostname) fail("No hostname given");

async function cf(method, path, body) {
  const init = { method, headers: { Authorization: `Bearer ${token}` } };
  if (body !== undefined) {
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
  // Try the hostname's parent names, longest first, until one is a zone in this account.
  const labels = hostname.split(".");
  for (let i = 1; i < labels.length - 1; i++) {
    const name = labels.slice(i).join(".");
    try {
      const data = await cf("GET", `/zones?name=${encodeURIComponent(name)}`);
      if (data.result?.length) {
        console.log(`Zone ${name} found`);
        return data.result[0].id;
      }
    } catch (error) {
      fail(`Could not look up the zone for ${hostname} (${error.message}). Run this workflow by hand with the zone ID from the domain's Overview page.`);
    }
  }
  fail(`No Cloudflare zone for ${hostname} in this account. Run this workflow by hand with the zone ID.`);
}

try {
  // 1. The tunnel, run from the box with a token; its routes are kept at Cloudflare.
  const found = await cf("GET", `/accounts/${account}/cfd_tunnel?name=${encodeURIComponent(tunnelName)}&is_deleted=false`);
  let tunnel = found.result?.[0];
  if (tunnel) console.log(`Tunnel ${tunnelName} already exists`);
  else {
    tunnel = (await cf("POST", `/accounts/${account}/cfd_tunnel`, { name: tunnelName, config_src: "cloudflare" })).result;
    console.log(`Tunnel ${tunnelName} created`);
  }
  const id = tunnel.id;

  // 2. Its route: the public name goes to the game server on the box; anything else is 404.
  await cf("PUT", `/accounts/${account}/cfd_tunnel/${id}/configurations`, {
    config: {
      ingress: [
        ...hostnames.map((name) => ({ hostname: name, service: `http://127.0.0.1:${port}`, originRequest: {} })),
        { service: "http_status:404" },
      ],
    },
  });
  console.log(`Route set: ${hostnames.join(", ")} -> http://127.0.0.1:${port} on the box`);

  // 3. The DNS records, proxied CNAMEs to the tunnel.
  const zone = await zoneId();
  const target = `${id}.cfargotunnel.com`;
  for (const name of hostnames) {
    const records = (await cf("GET", `/zones/${zone}/dns_records?name=${encodeURIComponent(name)}`)).result ?? [];
    if (records.length === 0) {
      await cf("POST", `/zones/${zone}/dns_records`, { type: "CNAME", name, content: target, proxied: true, ttl: 1, comment: "baize game server (Cloudflare Tunnel)" });
      console.log(`DNS record created: ${name} -> the tunnel`);
    } else {
      const same = records.length === 1 && records[0].type === "CNAME" && records[0].content === target;
      if (!same) fail(`${name} already has a DNS record that points elsewhere (${records.map((r) => r.type).join(", ")}). Remove or rename it, then run this again.`);
      if (!records[0].proxied) await cf("PATCH", `/zones/${zone}/dns_records/${records[0].id}`, { proxied: true });
      console.log(`DNS record for ${name} already points at the tunnel`);
    }
  }

  // 4. The token the box runs the tunnel with.
  if (tokenFile) {
    const runToken = (await cf("GET", `/accounts/${account}/cfd_tunnel/${id}/token`)).result;
    if (typeof runToken !== "string" || !runToken) fail("Cloudflare gave no tunnel token");
    console.log(`::add-mask::${runToken}`);
    writeFileSync(tokenFile, `TUNNEL_TOKEN=${runToken}\n`, { mode: 0o600 });
    console.log("Tunnel token saved for the box (not shown)");
  }
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
