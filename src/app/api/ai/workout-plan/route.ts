import { NextResponse, type NextRequest } from "next/server";
import { checkRateLimit } from "@/lib/apiRateLimit";
import { requestGeminiWorkout, validateWorkoutGenerationRequest } from "@/lib/geminiWorkout";

export const runtime = "nodejs";
export const maxDuration = 30;

const MAX_BODY_BYTES = 16 * 1024;
const NO_STORE_HEADERS = { "Cache-Control": "no-store, max-age=0" };

function errorResponse(status: number, code: string, message: string, extraHeaders?: HeadersInit) {
  return NextResponse.json({ error: { code, message } }, { status, headers: { ...NO_STORE_HEADERS, ...extraHeaders } });
}

async function readJson(request: Request): Promise<{ ok: true; value: unknown } | { ok: false; tooLarge?: boolean }> {
  const length = Number(request.headers.get("content-length"));
  if (Number.isFinite(length) && length > MAX_BODY_BYTES) return { ok: false, tooLarge: true };
  if (!request.body) return { ok: false };

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) {
        await reader.cancel();
        return { ok: false, tooLarge: true };
      }
      chunks.push(value);
    }
    const body = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
    return { ok: true, value: JSON.parse(new TextDecoder().decode(body)) as unknown };
  } catch {
    return { ok: false };
  } finally {
    reader.releaseLock();
  }
}

function clientKey(request: NextRequest) {
  const address = request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim();
  return address || "unknown-client";
}

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (origin) {
    try {
      if (new URL(origin).origin !== new URL(request.url).origin) return errorResponse(403, "ORIGIN_REJECTED", "This request must come from the FormGuard site.");
    } catch {
      return errorResponse(403, "ORIGIN_REJECTED", "This request must come from the FormGuard site.");
    }
  }

  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    return errorResponse(415, "JSON_REQUIRED", "Send the workout request as JSON.");
  }

  const limit = checkRateLimit(clientKey(request));
  if (!limit.allowed) {
    return errorResponse(429, "RATE_LIMITED", "Too many workout suggestions were requested. Try again later.", { "Retry-After": String(limit.retryAfterSeconds) });
  }

  const body = await readJson(request);
  if (!body.ok) return errorResponse(body.tooLarge ? 413 : 400, body.tooLarge ? "REQUEST_TOO_LARGE" : "INVALID_JSON", body.tooLarge ? "The request is too large." : "The request body must be valid JSON.");

  const validated = validateWorkoutGenerationRequest(body.value);
  if (!validated.ok) return errorResponse(400, "INVALID_REQUEST", validated.error);

  const result = await requestGeminiWorkout(validated.value);
  if (result.ok) return NextResponse.json({ recommendation: result.recommendation }, { headers: NO_STORE_HEADERS });

  switch (result.reason) {
    case "missing_key":
      return errorResponse(503, "AI_NOT_CONFIGURED", "The AI Coach is not configured yet.");
    case "rate_limit":
      return errorResponse(429, "PROVIDER_RATE_LIMITED", "The AI Coach is busy. Try again shortly.", result.retryAfter ? { "Retry-After": result.retryAfter } : undefined);
    case "timeout":
      return errorResponse(504, "AI_TIMEOUT", "The AI Coach took too long to respond. Please try again.");
    case "invalid_response":
      return errorResponse(502, "INVALID_AI_RESPONSE", "The AI Coach returned a plan that could not be safely used. Please try again.");
    case "provider_error":
      return errorResponse(502, "AI_UNAVAILABLE", "The AI Coach is temporarily unavailable. Please try again later.");
  }
}
