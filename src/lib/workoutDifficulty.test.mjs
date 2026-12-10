import test from "node:test";
import assert from "node:assert/strict";
import { difficultyForSession, isWorkoutDifficultyFeedback, parseWorkoutDifficulty, upsertWorkoutDifficulty } from "./workoutDifficulty.ts";

const rating = { id: "guided:one", activityType: "guided", activityId: "one", sessionIds: ["set-a", "set-b"], difficulty: "hard", reportedAt: "2026-12-11T10:00:00Z" };

test("difficulty feedback validates and can be linked to saved analyzer sessions", () => {
  assert.equal(isWorkoutDifficultyFeedback(rating), true);
  assert.equal(isWorkoutDifficultyFeedback({ ...rating, difficulty: "extreme" }), false);
  assert.equal(difficultyForSession("set-b", [rating]), "hard");
  assert.equal(difficultyForSession("missing", [rating]), null);
});

test("difficulty feedback can be changed and invalid storage is ignored", () => {
  const updated = upsertWorkoutDifficulty([rating], { activityType: "guided", activityId: "one", sessionIds: ["set-a", "set-b"], difficulty: "moderate" });
  assert.equal(updated.length, 1);
  assert.equal(updated[0].difficulty, "moderate");
  assert.deepEqual(parseWorkoutDifficulty("not json"), []);
  assert.deepEqual(parseWorkoutDifficulty(JSON.stringify([rating, { ...rating, reportedAt: "bad" }])), [rating]);
});
