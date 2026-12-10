import { NextResponse, type NextRequest } from "next/server";
import { AgentRequestError, runAiAgentTurn, validateAgentContext, type AgentMessage } from "@/lib/aiAgent";
import { checkRateLimit } from "@/lib/apiRateLimit";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_BODY_BYTES = 64 * 1024;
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
      if (total > MAX_BODY_BYTES) { await reader.cancel(); return { ok: false, tooLarge: true }; }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return { ok: true, value: JSON.parse(new TextDecoder().decode(bytes)) as unknown };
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
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) return errorResponse(415, "JSON_REQUIRED", "Send the coach request as JSON.");

  const limit = checkRateLimit(`agent:${clientKey(request)}`, { limit: 8 });
  if (!limit.allowed) return errorResponse(429, "RATE_LIMITED", "Too many AI Coach requests were made. Try again later.", { "Retry-After": String(limit.retryAfterSeconds) });

  const body = await readJson(request);
  if (!body.ok) return errorResponse(body.tooLarge ? 413 : 400, body.tooLarge ? "REQUEST_TOO_LARGE" : "INVALID_JSON", body.tooLarge ? "The request is too large." : "The request body must be valid JSON.");
  if (!body.value || typeof body.value !== "object" || Array.isArray(body.value)) return errorResponse(400, "INVALID_REQUEST", "Send a message and current application context.");

  const payload = body.value as { message?: unknown; conversation?: unknown; context?: unknown };
  if (typeof payload.message !== "string" || !payload.message.trim() || payload.message.length > 1000) return errorResponse(400, "INVALID_MESSAGE", "The message must contain 1 to 1000 characters.");
  if (payload.conversation !== undefined && (!Array.isArray(payload.conversation) || payload.conversation.length > 12)) return errorResponse(400, "INVALID_CONVERSATION", "Conversation context must contain at most 12 recent messages.");
  const conversation: AgentMessage[] = [];
  for (const entry of (payload.conversation ?? []) as unknown[]) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return errorResponse(400, "INVALID_CONVERSATION", "Each conversation message must contain a role and text.");
    const message = entry as { role?: unknown; text?: unknown };
    if ((message.role !== "user" && message.role !== "assistant") || typeof message.text !== "string" || !message.text.trim() || message.text.length > 1000) {
      return errorResponse(400, "INVALID_CONVERSATION", "Each conversation message must contain a valid role and up to 1000 characters of text.");
    }
    conversation.push({ role: message.role, text: message.text });
  }

  const validated = validateAgentContext(payload.context);
  if (!validated.ok) return errorResponse(400, "INVALID_CONTEXT", validated.error);

  try {
    const result = await runAiAgentTurn({ message: payload.message.trim(), conversation, context: validated.context });
    return NextResponse.json({ reply: result.reply, ...(result.proposal ? { proposal: result.proposal } : {}), toolsUsed: result.toolNames }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    if (error instanceof AgentRequestError) {
      if (error.reason === "missing_key") return errorResponse(503, "AI_NOT_CONFIGURED", "The AI Coach is not configured yet.");
      if (error.reason === "rate_limit") return errorResponse(429, "PROVIDER_RATE_LIMITED", "The AI Coach is busy. Try again shortly.");
      if (error.reason === "timeout") return errorResponse(504, "AI_TIMEOUT", "The AI Coach took too long to respond. Please try again.");
      if (error.reason === "invalid_response") return errorResponse(502, "INVALID_AI_RESPONSE", "The AI Coach returned a response that could not be used. Please try again.");
    }
    return errorResponse(502, "AI_UNAVAILABLE", "The AI Coach is temporarily unavailable. Please try again later.");
  }
}
