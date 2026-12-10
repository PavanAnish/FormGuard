import test from "node:test";
import assert from "node:assert/strict";
import {
  createDefaultWorkoutPlan,
  isWorkoutPlan,
  movePlanDay,
  parseWorkoutPlan,
} from "./workoutPlan.ts";

test("default plan has five tracked workout days and two recovery days", () => {
  const plan = createDefaultWorkoutPlan();
  assert.equal(plan.days.length, 7);
  assert.equal(plan.days.filter((day) => !day.restDay).length, 5);
  assert.equal(plan.days.filter((day) => day.restDay).length, 2);
  assert.ok(plan.days.flatMap((day) => day.exercises).every((exercise) => exercise.exerciseId !== "unsupported"));
  assert.equal(isWorkoutPlan(plan), true);
});

test("saved plans reload and invalid or malformed data falls back to the template", () => {
  const plan = createDefaultWorkoutPlan();
  assert.deepEqual(parseWorkoutPlan(JSON.stringify(plan)), plan);
  assert.deepEqual(parseWorkoutPlan("not json"), createDefaultWorkoutPlan());
  const invalid = structuredClone(plan);
  invalid.days[0].exercises[0].exerciseId = "unsupported";
  assert.equal(isWorkoutPlan(invalid), false);
  assert.deepEqual(parseWorkoutPlan(JSON.stringify(invalid)), createDefaultWorkoutPlan());
});

test("rescheduling onto a rest day preserves five workouts and creates a new rest day", () => {
  const plan = movePlanDay(createDefaultWorkoutPlan(), 0, 5);
  assert.equal(plan.days[0].restDay, true);
  assert.equal(plan.days[5].title, "Upper Body Push");
  assert.equal(plan.days.filter((day) => day.restDay).length, 2);
  assert.equal(plan.days.filter((day) => !day.restDay).length, 5);
});

test("rescheduling onto another workout swaps both days", () => {
  const plan = movePlanDay(createDefaultWorkoutPlan(), 0, 1);
  assert.equal(plan.days[0].title, "Lower Body");
  assert.equal(plan.days[1].title, "Upper Body Push");
  assert.equal(plan.days.filter((day) => !day.restDay).length, 5);
});
