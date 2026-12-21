/**
 * The game server a new table uses unless the player names another. Empty means the
 * player pastes one in under "Play with friends" the first time.
 */
export const DEFAULT_SERVER = "";

/**
 * The game servers offered under "Play with friends": Google Cloud Run (starts at once,
 * the main address) and the Prized box (its own address, wakes in about 20 seconds).
 */
export const KNOWN_SERVERS: { id: "cloud" | "prized"; url: string }[] = [
  { id: "cloud", url: "https://baize.companyresearch.org" },
  { id: "prized", url: "https://baize-prized.companyresearch.org" },
];
