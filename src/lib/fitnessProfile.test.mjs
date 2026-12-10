import test from "node:test";
import assert from "node:assert/strict";
import {
  createPersonalizedWorkoutPlan,
  emptyFitnessProfile,
  isFitnessProfile,
  isFitnessProfileComplete,
  parseFitnessProfile,
} from "./fitnessProfile.ts";
import { isWorkoutPlan } from "./workoutPlan.ts";

test("empty and malformed profiles remain usable as incomplete preferences", () => {
  const profile = emptyFitnessProfile();
  assert.equal(isFitnessProfile(profile), true);
  assert.equal(isFitnessProfileComplete(profile), false);
  assert.deepEqual(parseFitnessProfile("invalid"), profile);
});

test("complete profiles load and preferred days, goal, equipment and level shape a plan", () => {
  const profile = {
    version: 1,
    experience: "beginner",
    goal: "strength",
    equipment: ["dumbbells"],
    workoutMinutes: 20,
    preferredDays: [1, 4],
    restrictions: [],
  };
  assert.equal(isFitnessProfileComplete(profile), true);
  assert.deepEqual(parseFitnessProfile(JSON.stringify(profile)), profile);

  const plan = createPersonalizedWorkoutPlan(profile);
  assert.equal(isWorkoutPlan(plan), true);
  assert.deepEqual(plan.days.filter((day) => !day.restDay).map((day) => day.weekday), [1, 4]);
  assert.ok(plan.days[1].category.includes("STRENGTH · DUMBBELLS"));
  assert.ok(plan.days[1].exercises.every((exercise) => exercise.sets === 2 && exercise.targetReps === 8));
});

test("movement restrictions remove named supported exercises from a personalized plan", () => {
  const plan = createPersonalizedWorkoutPlan({
    ...emptyFitnessProfile(),
    experience: "intermediate",
    goal: "general_fitness",
    equipment: ["no_equipment"],
    preferredDays: [0, 1, 2],
    restrictions: ["Squats", "Jumping jacks"],
  });
  const used = plan.days.flatMap((day) => day.exercises).map((exercise) => exercise.exerciseId);
  assert.equal(used.includes("squat"), false);
  assert.equal(used.includes("jumping_jacks"), false);
});
