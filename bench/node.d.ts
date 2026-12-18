// The project has no Node types; the bench tools need only this.
declare module "node:fs" {
  export function readFileSync(path: string, encoding: "utf8"): string;
}
