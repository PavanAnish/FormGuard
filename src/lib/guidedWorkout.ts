import { EXERCISES, type TrackedExerciseId } from "./workoutPlan.ts";

export const GUIDED_WORKOUTS_KEY = "formguard.guided-workouts.v1";

export interface GuidedSetResult {
  id: string;
  planExerciseId: string;
  exerciseId: TrackedExerciseId;
  setNumber: number;
  targetReps: number;
  actualReps: number;
  durationSeconds: number;
  trackingInterruptions: number;
  completedAt: string;
}

export interface GuidedWorkoutRecord {
  id: string;
  title: string;
  weekday: number;
  startedAt: string;
  completedAt: string | null;
  status: "in_progress" | "completed" | "ended_early";
  sets: GuidedSetResult[];
  skippedExercises: string[];
}

export function isGuidedWorkoutRecord(value: unknown): value is GuidedWorkoutRecord {
  if (!value || typeof value !== "object") return false;
  const record = value as Partial<GuidedWorkoutRecord>;
  return typeof record.id === "string" && typeof record.title === "string" && Number.isInteger(record.weekday) &&
    (record.weekday ?? -1) >= 0 && (record.weekday ?? 7) <= 6 && typeof record.startedAt === "string" &&
    (record.completedAt === null || typeof record.completedAt === "string") &&
    (record.status === "in_progress" || record.status === "completed" || record.status === "ended_early") &&
    Array.isArray(record.sets) && record.sets.every((entry) => !!entry && typeof entry === "object" &&
      typeof entry.id === "string" && typeof entry.planExerciseId === "string" && typeof entry.exerciseId === "string" && entry.exerciseId in EXERCISES &&
      Number.isInteger(entry.setNumber) && entry.setNumber >= 1 && Number.isInteger(entry.targetReps) && entry.targetReps >= 1 &&
      Number.isInteger(entry.actualReps) && entry.actualReps >= 0 && Number.isFinite(entry.durationSeconds) && entry.durationSeconds >= 0 &&
      Number.isInteger(entry.trackingInterruptions) && entry.trackingInterruptions >= 0 && typeof entry.completedAt === "string") &&
    Array.isArray(record.skippedExercises) && record.skippedExercises.every((id) => typeof id === "string" && id.length > 0);
}

export function parseGuidedWorkouts(raw: string | null): GuidedWorkoutRecord[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isGuidedWorkoutRecord).slice(0, 50) : [];
  } catch { return []; }
}

