import { createHash } from "node:crypto";

/**
 * Shiny Houses call — server constants.
 *
 * Same engine as BOLEY ("one engine, many storefronts"): the page mints a
 * LiveKit token and explicitly dispatches the "shiny-houses-agent" worker
 * on the same LiveKit project as BOLEY (the sandbox-named project all the
 * storefront workers register on). The WORKER is the authoritative gate
 * (SHINY_HOUSES_PAUSED on the worker); this page route additionally honors
 * SHINY_HOUSES_CALL_PAUSED=1 as a page-side stop if it is ever set.
 */

export const SHINY_HOUSES_LIVEKIT_HOST =
  "boley-test-sandbox-pwvvxvlq.livekit.cloud";
export const SHINY_HOUSES_AGENT_NAME = "shiny-houses-agent";
export const SHINY_HOUSES_DEPLOYMENT = "shiny-houses";
export const SHINY_HOUSES_ROOM_PREFIX = "shiny-houses-";
export const SHINY_HOUSES_CALLER_PREFIX = "shiny-houses-caller-";
export const BUSINESS_DISPLAY = "Shiny Houses Cleaning Services LLC";

export function shinyHousesCallPaused(): boolean {
  return process.env.SHINY_HOUSES_CALL_PAUSED === "1";
}

export function safeErrorType(error: unknown): string {
  if (error instanceof Error) return error.name || "Error";
  return typeof error;
}

export function attemptFingerprint(attemptId: string): string {
  if (!attemptId) return "unavailable";
  return createHash("sha256").update(attemptId).digest("hex").slice(0, 12);
}

export async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  message: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
