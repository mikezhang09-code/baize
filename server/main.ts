import { createApp } from "./app";

/**
 * Start the Baize table server.
 *
 *   node baize-server.mjs [--port 8080] [--host 0.0.0.0] [--static ./public]
 *
 * With --static, the server also serves the built page, so its own link opens the game.
 */
function arg(name: string, fallback: string | null): string | null {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && process.argv[at + 1]) return process.argv[at + 1]!;
  return process.env[`BAIZE_${name.toUpperCase()}`] ?? fallback;
}

const port = Number(arg("port", "8080"));
const host = arg("host", "0.0.0.0")!;
const staticDir = arg("static", null);
const app = createApp({ staticDir });

app.server.listen(port, host, () => {
  console.log(`baize table server on http://${host}:${port}${staticDir ? ` serving ${staticDir}` : ""}`);
});

const shutdown = () => {
  app.stop();
  app.server.close(() => process.exit(0));
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
