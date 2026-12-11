import test from "node:test";
import assert from "node:assert/strict";
import { applyLiveSessionToGuidedAndPlan, isGuidedWorkoutRecord, parseGuidedWorkouts } from "./guidedWorkout.ts";
import { createDefaultWorkoutPlan, dateForWeekday, localDateKey } from "./workoutPlan.ts";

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

test("ending live training completes the guided workout and marks the workout plan day complete", () => {
  const plan = createDefaultWorkoutPlan();
  const now = new Date(2026, 11, 11, 10, 0, 0);
  const liveSession = {
    id: "live-session-1",
    date: now.toISOString(),
    durationSeconds: 55,
    repetitions: 12,
    bottomAngles: [88, 90],
    averageBottomAngle: 89,
    depthDifferences: [2],
    trackingInterruptions: 0,
    coachingFeedback: [],
    exercise: "squat",
  };
  const result = applyLiveSessionToGuidedAndPlan({
    guidedRunId: "guided-1",
    weekday: 0,
    planExerciseId: plan.days[0].exercises[0].id,
    setNumber: 1,
    session: liveSession,
    records: [{ ...record, id: "guided-1", weekday: 0, sets: [] }],
    plan,
    now,
  });

  assert.equal(result.updatedRun?.status, "completed");
  assert.equal(result.updatedRun?.sets.length, 1);
  assert.equal(result.updatedRun?.sets[0]?.actualReps, 12);
  assert.ok(result.plan.completedOn.includes(localDateKey(dateForWeekday(0, now))));
});
