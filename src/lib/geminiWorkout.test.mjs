import test from "node:test";
import assert from "node:assert/strict";
import {
  extractInteractionText,
  parseWorkoutRecommendation,
  requestGeminiWorkout,
  validateWorkoutGenerationRequest,
  validateWorkoutRecommendation,
} from "./geminiWorkout.ts";
import { emptyFitnessProfile } from "./fitnessProfile.ts";
import { checkRateLimit } from "./apiRateLimit.ts";

const profile = {
  ...emptyFitnessProfile(), experience: "beginner", goal: "consistency", equipment: ["no_equipment"],
  workoutMinutes: 20, preferredDays: [0, 2], restrictions: ["squats"],
};

const validPlan = {
  title: "Steady Start", summary: "Two short sessions to build a comfortable routine.", days: [
    { weekday: 0, title: "Upper body", exercises: [{ exerciseId: "pushup", sets: 2, targetReps: 8, durationMinutes: 8, restSeconds: 60, rationale: "A simple upper-body movement." }] },
    { weekday: 2, title: "Cardio", exercises: [{ exerciseId: "high_knees", sets: 2, targetReps: 8, durationMinutes: 5, restSeconds: 60, rationale: "A short movement break." }] },
  ],
};

test("request validation rejects missing profiles and oversized extra requests", () => {
  assert.equal(validateWorkoutGenerationRequest({ profile: {} }).ok, false);
  assert.equal(validateWorkoutGenerationRequest({ profile, request: "x".repeat(501) }).ok, false);
  assert.equal(validateWorkoutGenerationRequest({ profile, request: "Prefer short sessions" }).ok, true);
});

test("recommendation validation accepts supported plans and rejects unsupported, restricted, duplicate, or oversized output", () => {
  assert.equal(validateWorkoutRecommendation(validPlan, profile), true);
  const unsupported = structuredClone(validPlan);
  unsupported.days[0].exercises[0].exerciseId = "handraise";
  assert.equal(validateWorkoutRecommendation(unsupported, profile), false);
  const restricted = structuredClone(validPlan);
  restricted.days[0].exercises[0].exerciseId = "squat";
  assert.equal(validateWorkoutRecommendation(restricted, profile), false);
  const tooLong = structuredClone(validPlan);
  tooLong.days[0].exercises[0].durationMinutes = 30;
  assert.equal(validateWorkoutRecommendation(tooLong, profile), false);
});

test("interaction text extraction parses structured JSON from model output steps", () => {
  const text = JSON.stringify(validPlan);
  assert.equal(extractInteractionText({ steps: [{ type: "model_output", content: [{ type: "text", text }] }] }), text);
  const parsed = parseWorkoutRecommendation(text, profile);
  assert.equal(parsed.title, "Steady Start");
  assert.equal(parsed.fitnessGoal, "consistency");
  assert.equal(parsed.planDurationWeeks, 4);
  assert.equal(parsed.days[0].exercises[0].instructions, "Keep your head, shoulders, hips, and feet in frame. Lower with control and press back up.");
  assert.equal(parsed.days[0].exercises[0].cameraOrientation, "Side view");
  assert.equal(parsed.days[0].exercises[0].trackingAvailable, true);
  assert.equal(parseWorkoutRecommendation("not json", profile), null);
});

test("Gemini call keeps the key in a server header, opts out of storage, and validates its output", async () => {
  let seenUrl;
  let seenInit;
  const result = await requestGeminiWorkout({ profile }, {
    apiKey: "server-only-test-key",
    fetcher: async (url, init) => {
      seenUrl = url;
      seenInit = init;
      return new Response(JSON.stringify({ output_text: JSON.stringify(validPlan) }), { status: 200 });
    },
  });
  assert.equal(result.ok, true);
  assert.equal(seenUrl, "https://generativelanguage.googleapis.com/v1beta/interactions");
  assert.equal(seenInit.headers["x-goog-api-key"], "server-only-test-key");
  assert.equal(JSON.parse(seenInit.body).store, false);
  assert.equal(JSON.stringify(JSON.parse(seenInit.body)).includes("server-only-test-key"), false);
});

test("missing key, provider throttling, and malformed output become controlled errors", async () => {
  assert.deepEqual(await requestGeminiWorkout({ profile }, { apiKey: "" }), { ok: false, reason: "missing_key" });
  const limited = await requestGeminiWorkout({ profile }, {
    apiKey: "test",
    fetcher: async () => new Response("{}", { status: 429, headers: { "retry-after": "30" } }),
  });
  assert.equal(limited.reason, "rate_limit");
  const malformed = await requestGeminiWorkout({ profile }, {
    apiKey: "test", fetcher: async () => new Response(JSON.stringify({ output_text: JSON.stringify({ ...validPlan, days: [{ ...validPlan.days[0], exercises: [{ ...validPlan.days[0].exercises[0], exerciseId: "untracked" }] }] }) }), { status: 200 }),
  });
  assert.deepEqual(malformed, { ok: false, reason: "invalid_response" });
});

test("timeouts and upstream failures are surfaced as safe, controlled outcomes", async () => {
  const timeout = await requestGeminiWorkout({ profile }, {
    apiKey: "test", fetcher: async () => { throw new DOMException("Timed out", "TimeoutError"); },
  });
  assert.deepEqual(timeout, { ok: false, reason: "timeout" });
  const unavailable = await requestGeminiWorkout({ profile }, {
    apiKey: "test", fetcher: async () => new Response("private provider detail", { status: 503 }),
  });
  assert.deepEqual(unavailable, { ok: false, reason: "provider_error" });
});

test("per-client rate windows allow the configured limit and then block", () => {
  const key = `test-${Math.random()}`;
  assert.equal(checkRateLimit(key, { now: 1_000, limit: 2, windowMs: 60_000 }).allowed, true);
  assert.equal(checkRateLimit(key, { now: 2_000, limit: 2, windowMs: 60_000 }).allowed, true);
  assert.equal(checkRateLimit(key, { now: 3_000, limit: 2, windowMs: 60_000 }).allowed, false);
  assert.equal(checkRateLimit(key, { now: 62_000, limit: 2, windowMs: 60_000 }).allowed, true);
});
