import test from "node:test";
import assert from "node:assert/strict";
import { parseCompletedWorkoutSessions, SquatSessionAccumulator, summarizeAngles, WORKOUT_SESSIONS_KEY } from "./workoutSessions.ts";

const session = {
  id: "session-1", date: "2026-12-10T10:00:00.000Z", durationSeconds: 62, repetitions: 2,
  bottomAngles: [94, 99], averageBottomAngle: 96.5, depthDifferences: [5], trackingInterruptions: 1,
  coachingFeedback: ["Rep complete"],
};

test("session history parser tolerates malformed storage and filters invalid records", () => {
  assert.equal(WORKOUT_SESSIONS_KEY, "formguard.completed-sessions.v1");
  assert.deepEqual(parseCompletedWorkoutSessions("broken"), []);
  assert.deepEqual(parseCompletedWorkoutSessions(JSON.stringify([session, { ...session, repetitions: -1 }])), [session]);
});

test("session history preserves exercise-specific measured jumping-jack angles", () => {
  const jumpingJacks = { ...session, exercise: "jumping_jacks", bottomAngles: [], averageBottomAngle: null, depthDifferences: [], jointAngleMetrics: { shoulderElevation: [158.2], hipLegSeparation: [132.7] } };
  assert.deepEqual(parseCompletedWorkoutSessions(JSON.stringify([jumpingJacks])), [jumpingJacks]);
  assert.deepEqual(parseCompletedWorkoutSessions(JSON.stringify([{ ...jumpingJacks, jointAngleMetrics: { shoulderElevation: [181] } }])), []);
});

test("angle summaries use measured values and pairwise differences", () => {
  assert.deepEqual(summarizeAngles([]), { average: null, differences: [] });
  assert.deepEqual(summarizeAngles([94, 99, 96]), { average: 96.33333333333333, differences: [5, 3] });
});

test("session accumulator saves only completed measured squat bottoms and counts tracking interruptions", () => {
  const accumulator = new SquatSessionAccumulator();
  const sample = (overrides = {}) => ({ state:"STANDING", reps:0, kneeAngle:170, confidence:0.9, side:"left", tracking:"tracked", feedback:"Standing ready", ...overrides });
  accumulator.consume(sample());
  accumulator.consume(sample({ state:"BOTTOM", kneeAngle:99 }));
  accumulator.consume(sample({ state:"BOTTOM", kneeAngle:94 }));
  assert.deepEqual(accumulator.consume(sample({ state:"STANDING", reps:1 })).bottomAngles, [94]);
  accumulator.consume(sample({ state:"BOTTOM", kneeAngle:82, reps:1 }));
  assert.deepEqual(accumulator.consume(sample({ state:"STANDING", tracking:"tracking_lost", kneeAngle:null, confidence:null, reps:1 })).bottomAngles, [94]);
  assert.equal(accumulator.consume(sample({ reps:1, tracking:"tracking_lost", kneeAngle:null, confidence:null })).trackingInterruptions, 1);
  accumulator.consume(sample({ state:"BOTTOM", kneeAngle:91, reps:1 }));
  assert.deepEqual(accumulator.consume(sample({ state:"STANDING", reps:2 })).bottomAngles, [94, 91]);
});
