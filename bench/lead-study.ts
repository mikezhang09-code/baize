import { kinds, load } from "./lead-lib";

/**
 * npm run bench:lead-study -- <file.jsonl> [file.jsonl ...]
 *
 * Reads opening-lead studies written by bench:leads and prints, for each kind of
 * lead against notrump and against a suit, how many tricks it gives the defenders
 * compared with the average lead on the same deal, and the IMPs it wins against
 * the rules' own lead.
 */
declare const process: { argv: string[] };
const files = process.argv.slice(2).filter((arg) => arg !== "--");
const studies = load(files);
kinds(studies, "NT");
kinds(studies, "suit");
