import test from "node:test";
import assert from "node:assert/strict";
import {
  executeAgentTool,
  extractFunctionCalls,
  requestGeminiAgentModel,
  runAiAgentTurn,
  validateAgentContext,
} from "./aiAgent.ts";
import { savePlanAfterUserApproval } from "./aiApproval.ts";
import { emptyFitnessProfile } from "./fitnessProfile.ts";
import { createDefaultWorkoutPlan, WORKOUT_PLAN_KEY } from "./workoutPlan.ts";

const profile = {
  ...emptyFitnessProfile(), experience: "beginner", goal: "consistency", equipment: ["no_equipment"], preferredDays: [0, 2],
};
const context = { profile, history: [], currentPlan: createDefaultWorkoutPlan(), today: "2026-12-11" };

test("agent context validates local data and filters malformed workout sessions", () => {
  assert.equal(validateAgentContext({ ...context, history: [{ fake: true }] }).context.history.length, 0);
  assert.equal(validateAgentContext({ ...context, today: "2026-02-31" }).ok, false);
  assert.equal(validateAgentContext({ ...context, today: "2026-99-01" }).ok, false);
  assert.equal(validateAgentContext({ ...context, currentPlan: { version: 1 } }).ok, false);
});

test("controlled tools return profile, actual progress, and verified exercise information", async () => {
  const state = { generated: new Map(), generatedCount: 0 };
  const user = await executeAgentTool("getUserProfile", {}, { ...context, hasExistingPlan: true }, state);
  assert.equal(user.profile.goal, "consistency");
  const exercise = await executeAgentTool("getExerciseInstructions", { exerciseId: "lateral_raise" }, { ...context, hasExistingPlan: true }, state);
  assert.equal(exercise.trackingAvailable, true);
  assert.equal(exercise.cameraOrientation, "Front view");
  const unknown = await executeAgentTool("getExerciseInstructions", { exerciseId: "burpee" }, { ...context, hasExistingPlan: true }, state);
  assert.ok(unknown.error);
});

test("progress tool exposes user-reported difficulty without presenting it as measured data", async () => {
  const workout = { id: "session-one", date: "2026-12-11T10:00:00.000Z", durationSeconds: 600, repetitions: 18, bottomAngles: [], averageBottomAngle: null, depthDifferences: [], trackingInterruptions: 0, coachingFeedback: [], exercise: "squat" };
  const difficultyFeedback = [{ id: "session:session-one", activityType: "session", activityId: "session-one", sessionIds: ["session-one"], difficulty: "hard", reportedAt: "2026-12-11T10:15:00.000Z" }];
  const validated = validateAgentContext({ ...context, history: [workout], difficultyFeedback });
  assert.equal(validated.ok, true);
  const result = await executeAgentTool("getWeeklyProgress", {}, { ...validated.context, hasExistingPlan: true }, { generated: new Map(), generatedCount: 0 });
  assert.equal(result.completedSessions, 1);
  assert.equal(result.selfReportedDifficulty.source, "user-reported session feedback; not an inferred measurement");
  const history = await executeAgentTool("getWorkoutHistory", { limit: 1 }, { ...validated.context, hasExistingPlan: true }, { generated: new Map(), generatedCount: 0 });
  assert.equal(history.sessions[0].selfReportedDifficulty, "hard");
});

test("model function calls are executed by the app and tool results are returned for a final answer", async () => {
  const inputs = [];
  const result = await runAiAgentTurn({ message: "How did I do this week?", conversation: [], context: { ...context, hasExistingPlan: false } }, {
    callModel: async (input, options) => {
      inputs.push({ input, options });
      if (inputs.length === 1) return { steps: [{ type: "function_call", id: "call-1", name: "getWeeklyProgress", arguments: {} }] };
      return { steps: [{ type: "model_output", content: [{ type: "text", text: "I found no saved workouts in the last seven days." }] }] };
    },
  });
  assert.equal(result.reply, "I found no saved workouts in the last seven days.");
  assert.deepEqual(result.toolNames, ["getWeeklyProgress"]);
  assert.match(inputs[1].input, /completedSessions/);
  assert.equal(extractFunctionCalls({ steps: [{ type: "function_call", id: "x", name: "bad", arguments: "{" }] }).calls[0].arguments, null);
});

test("Gemini agent requests use stateless server-side tool declarations", async () => {
  let sent;
  await requestGeminiAgentModel("Help me plan", {
    apiKey: "server-test-key",
    tools: [{ type: "function", name: "getUserProfile" }],
    fetcher: async (_url, init) => { sent = init; return new Response(JSON.stringify({ steps: [] }), { status: 200 }); },
  });
  const body = JSON.parse(sent.body);
  assert.equal(body.store, false);
  assert.equal(body.tools[0].name, "getUserProfile");
  assert.equal(sent.headers["x-goog-api-key"], "server-test-key");
  assert.equal(body.input.includes("server-test-key"), false);
});

test("plan saving remains pending until the user explicitly approves the preview", () => {
  const recommendation = {
    title: "Steady Start", summary: "A modest week.", days: [{ weekday: 0, title: "Upper body", exercises: [{ exerciseId: "pushup", sets: 2, targetReps: 8, durationMinutes: 8, restSeconds: 60, rationale: "Build a routine." }] }],
  };
  const data = new Map();
  const storage = { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
  assert.deepEqual(savePlanAfterUserApproval(recommendation, profile, false, storage), { saved: false, reason: "approval_required" });
  assert.equal(data.has(WORKOUT_PLAN_KEY), false);
  const approved = savePlanAfterUserApproval(recommendation, profile, true, storage);
  assert.equal(approved.saved, true);
  assert.equal(approved.plan.days[0].exercises[0].targetReps, 8);
  assert.equal(approved.replacedExisting, false);
  assert.equal(JSON.parse(data.get(WORKOUT_PLAN_KEY)).version, 1);
});

test("approval rejects movements the user asked to avoid", () => {
  const recommendation = {
    title: "Lower body", summary: "A simple session.", days: [{ weekday: 0, title: "Legs", exercises: [{ exerciseId: "squat", sets: 2, targetReps: 8, durationMinutes: 8, restSeconds: 60, rationale: "Train legs." }] }],
  };
  const storage = { getItem: () => null, setItem: () => assert.fail("must not save") };
  assert.deepEqual(savePlanAfterUserApproval(recommendation, { ...profile, restrictions: ["squats"] }, true, storage), { saved: false, reason: "restricted_exercise" });
});
