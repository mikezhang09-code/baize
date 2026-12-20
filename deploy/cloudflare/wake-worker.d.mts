export interface WakeEnv {
  PRIZED_API_KEY?: string;
  PRIZED_BOX?: string;
  GAME_ORIGINS?: string;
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
declare const worker: {
  fetch(request: Request, env: WakeEnv, ctx: { waitUntil(promise: Promise<unknown>): void }): Promise<Response>;
};
export default worker;
