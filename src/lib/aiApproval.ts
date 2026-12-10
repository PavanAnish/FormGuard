import { createDefaultWorkoutPlan, EXERCISES, isWorkoutPlan, type PlanDay, type PlanExercise, type TrackedExerciseId, type WorkoutPlan, WORKOUT_PLAN_KEY } from "./workoutPlan.ts";
import type { FitnessProfile } from "./fitnessProfile.ts";
import type { WorkoutRecommendation } from "./geminiWorkout.ts";

export interface PlanStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export type PlanApprovalResult =
  | { saved: true; plan: WorkoutPlan; replacedExisting: boolean }
  | { saved: false; reason: "approval_required" | "invalid_plan" | "restricted_exercise" | "storage_error" };

const RESTRICTIONS: Partial<Record<TrackedExerciseId, string[]>> = {
  squat: ["squats"], pushup: ["push-up", "push up", "pushups", "push ups"],
  curl: ["curls", "bicep curl", "bicep curls"], jumping_jacks: ["jumping jack", "jumping jacks"],
  lateral_raise: ["lateral raises"], shoulder_press: ["shoulder presses"], high_knees: ["high knee"], calf_raise: ["calf raises"],
};

function restricted(id: TrackedExerciseId, profile: FitnessProfile) {
  const names = [EXERCISES[id].name.toLowerCase(), id.replaceAll("_", " "), ...(RESTRICTIONS[id] ?? [])];
  return profile.restrictions.some((restriction) => names.includes(restriction.trim().toLowerCase()));
}

function toStoredPlan(value: unknown): WorkoutPlan | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const recommendation = value as Partial<WorkoutRecommendation>;
  if (typeof recommendation.title !== "string" || !recommendation.title.trim() || recommendation.title.length > 80 ||
      typeof recommendation.summary !== "string" || recommendation.summary.length > 500 ||
      !Array.isArray(recommendation.days) || recommendation.days.length < 1 || recommendation.days.length > 7) return null;

  const plan = createDefaultWorkoutPlan();
  const usedDays = new Set<number>();
  plan.days = plan.days.map((day) => ({ ...day, title: "Recovery", category: "REST DAY", restDay: true, exercises: [] }));
  for (const day of recommendation.days) {
    if (!day || !Number.isInteger(day.weekday) || day.weekday < 0 || day.weekday > 6 || usedDays.has(day.weekday) ||
        typeof day.title !== "string" || !day.title.trim() || day.title.length > 80 ||
        !Array.isArray(day.exercises) || day.exercises.length < 1 || day.exercises.length > 8) return null;
    usedDays.add(day.weekday);
    const usedExercises = new Set<string>();
    const exercises: PlanExercise[] = [];
    for (const exercise of day.exercises) {
      if (!exercise || typeof exercise.exerciseId !== "string" || !(exercise.exerciseId in EXERCISES) || usedExercises.has(exercise.exerciseId) ||
          !Number.isInteger(exercise.sets) || exercise.sets < 1 || exercise.sets > 6 ||
          !Number.isInteger(exercise.targetReps) || exercise.targetReps < 1 || exercise.targetReps > 50 ||
          !Number.isInteger(exercise.durationMinutes) || exercise.durationMinutes < 1 || exercise.durationMinutes > 45 ||
          !Number.isInteger(exercise.restSeconds) || exercise.restSeconds < 0 || exercise.restSeconds > 300) return null;
      usedExercises.add(exercise.exerciseId);
      exercises.push({
        id: `ai-${day.weekday}-${exercise.exerciseId}-${exercises.length}`,
        exerciseId: exercise.exerciseId, sets: exercise.sets, targetReps: exercise.targetReps,
        durationMinutes: exercise.durationMinutes, restSeconds: exercise.restSeconds, skipped: false,
      });
    }
    const planDay: PlanDay = { weekday: day.weekday, title: day.title, category: `AI COACH · ${recommendation.title}`, restDay: false, exercises };
    plan.days[day.weekday] = planDay;
  }
  return isWorkoutPlan(plan) ? plan : null;
}

/** Persists only after an explicit user action sets approved=true. Tool calls cannot invoke this server-side. */
export function savePlanAfterUserApproval(
  recommendation: unknown,
  profile: FitnessProfile,
  approved: boolean,
  storage: PlanStorage,
): PlanApprovalResult {
  if (approved !== true) return { saved: false, reason: "approval_required" };
  const plan = toStoredPlan(recommendation);
  if (!plan) return { saved: false, reason: "invalid_plan" };
  for (const day of plan.days) for (const exercise of day.exercises) if (restricted(exercise.exerciseId, profile)) return { saved: false, reason: "restricted_exercise" };
  try {
    const replacedExisting = Boolean(storage.getItem(WORKOUT_PLAN_KEY));
    storage.setItem(WORKOUT_PLAN_KEY, JSON.stringify(plan));
    return { saved: true, plan, replacedExisting };
  } catch {
    return { saved: false, reason: "storage_error" };
  }
}
