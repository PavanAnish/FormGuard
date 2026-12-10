import test from "node:test";
import assert from "node:assert/strict";
import { isGuidedWorkoutRecord, parseGuidedWorkouts } from "./guidedWorkout.ts";

const record = {
  id: "guided-1", title: "Lower body", weekday: 1, startedAt: "2026-12-11T10:00:00.000Z", completedAt: null,
  status: "in_progress", skippedExercises: [],
  sets: [{ id: "session-1", planExerciseId: "squat-day-1", exerciseId: "squat", setNumber: 1, targetReps: 10, actualReps: 7, durationSeconds: 42, trackingInterruptions: 1, completedAt: "2026-12-11T10:05:00.000Z" }],
};

test("guided session stores analyzer results apart from targets and validates supported exercises", () => {
  assert.equal(isGuidedWorkoutRecord(record), true);
  assert.equal(isGuidedWorkoutRecord({ ...record, sets: [{ ...record.sets[0], exerciseId: "unsupported" }] }), false);
  assert.equal(isGuidedWorkoutRecord({ ...record, sets: [{ ...record.sets[0], actualReps: -1 }] }), false);
});

test("guided history parsing filters malformed sessions and tolerates invalid storage", () => {
  assert.deepEqual(parseGuidedWorkouts("{broken"), []);
  assert.deepEqual(parseGuidedWorkouts(JSON.stringify([record, { ...record, weekday: 9 }])), [record]);
});
