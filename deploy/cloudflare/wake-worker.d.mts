export interface WakeEnv {
  PRIZED_API_KEY?: string;
  PRIZED_BOX?: string;
  GAME_ORIGINS?: string;
  /** The Cloud Run service's https address; set, the main address goes there. */
  ORIGIN_URL?: string;
  /** The Prized box's own address, kept when the main one goes to Cloud Run. */
  PRIZED_HOSTNAME?: string;
}
export interface WakeResult {
  state: string;
  was?: string;
  recent?: boolean;
  error?: string;
}
export const START_PATH: string;
export const WAKING_PAGE: string;
export function serverIsDown(response: Response | null): boolean;
export function fromGamePage(request: Request, env: WakeEnv): boolean;
export function wakeBox(env: WakeEnv, now?: number): Promise<WakeResult>;
export function cloudOrigin(env: WakeEnv): string | null;
export function proxyTo(origin: string, request: Request): Promise<Response>;
export function cloudFor(url: URL, env: WakeEnv): string | null;
export const DEFAULT_PRIZED_HOSTNAME: string;
declare const worker: {
  fetch(request: Request, env: WakeEnv, ctx: { waitUntil(promise: Promise<unknown>): void }): Promise<Response>;
};
export default worker;
