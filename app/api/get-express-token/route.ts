import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { AccessToken, AgentDispatchClient } from "livekit-server-sdk";
import {
  SHINY_HOUSES_AGENT_NAME,
  SHINY_HOUSES_CALLER_PREFIX,
  SHINY_HOUSES_DEPLOYMENT,
  SHINY_HOUSES_LIVEKIT_HOST,
  SHINY_HOUSES_ROOM_PREFIX,
  attemptFingerprint,
  safeErrorType,
  shinyHousesCallPaused,
  withTimeout,
} from "@/lib/shiny-houses-call";

/**
 * Shiny Houses token route.
 *
 * Mints the caller's LiveKit token and explicitly dispatches the
 * "shiny-houses-agent" worker (deployment "shiny-houses"), exactly the
 * way the BOLEY-family call pages do. There is NO payment gate on this
 * route: Julia's own $10 Stripe link does not exist yet, so for now the
 * page's start button begins the call directly. The worker itself stays
 * the authoritative gate (SHINY_HOUSES_PAUSED on the worker).
 */

export const dynamic = "force-dynamic";

const DISPATCH_TIMEOUT_MS = 6_000;
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function noStore(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function GET() {
  return noStore({ paused: shinyHousesCallPaused() });
}

export async function POST(request: Request) {
  const attemptIdHeader = request.headers.get("x-shiny-houses-attempt-id") || "";
  const attemptId = UUID.test(attemptIdHeader) ? attemptIdHeader : "unavailable";
  const attemptRef = attemptFingerprint(attemptId);

  if (shinyHousesCallPaused()) {
    return noStore(
      {
        error: "Calls are paused.",
        errorCode: "shiny_houses_paused",
        attemptId,
        attemptRef,
      },
      503
    );
  }

  try {
    const body: unknown = await request.json().catch(() => ({}));
    const language =
      body && typeof body === "object" && (body as { language?: unknown }).language === "es"
        ? "es"
        : "en";

    const apiKey = process.env.LIVEKIT_API_KEY;
    const apiSecret = process.env.LIVEKIT_API_SECRET;
    const livekitUrl = process.env.LIVEKIT_URL;
    if (!apiKey || !apiSecret || !livekitUrl) {
      return noStore(
        {
          error: "LiveKit server configuration is incomplete.",
          errorCode: "configuration_incomplete",
          attemptId,
          attemptRef,
        },
        500
      );
    }
    const parsedUrl = new URL(livekitUrl);
    if (
      parsedUrl.protocol !== "wss:" ||
      parsedUrl.hostname !== SHINY_HOUSES_LIVEKIT_HOST
    ) {
      return noStore(
        {
          error: "The LiveKit project configuration is invalid.",
          errorCode: "project_mismatch",
          attemptId,
          attemptRef,
        },
        500
      );
    }

    const callId = randomUUID();
    const roomName = `${SHINY_HOUSES_ROOM_PREFIX}${callId}`;
    const identity = `${SHINY_HOUSES_CALLER_PREFIX}${callId}`;

    const dispatchClient = new AgentDispatchClient(
      livekitUrl.replace(/^wss:/, "https:"),
      apiKey,
      apiSecret,
      { requestTimeout: 5 }
    );
    const dispatch = await withTimeout(
      dispatchClient.createDispatch(roomName, SHINY_HOUSES_AGENT_NAME, {
        metadata: JSON.stringify({ language }),
        deployment: SHINY_HOUSES_DEPLOYMENT,
      }),
      DISPATCH_TIMEOUT_MS,
      "LiveKit dispatch timed out"
    );

    const token = new AccessToken(apiKey, apiSecret, {
      identity,
      ttl: "15m",
    });
    token.addGrant({
      roomJoin: true,
      room: roomName,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
    });

    return noStore({
      serverUrl: livekitUrl,
      participantToken: await token.toJwt(),
      roomName,
      callId,
      dispatchId: dispatch?.id || null,
      agentName: SHINY_HOUSES_AGENT_NAME,
      deployment: SHINY_HOUSES_DEPLOYMENT,
      attemptId,
      attemptRef,
    });
  } catch (error) {
    return noStore(
      {
        error: "The call could not be started.",
        errorCode: "shiny_houses_start_failed",
        errorType: safeErrorType(error),
        attemptId,
        attemptRef,
      },
      503
    );
  }
}
