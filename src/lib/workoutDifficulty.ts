export const WORKOUT_DIFFICULTY_KEY = "formguard.workout-difficulty.v1";
export const DIFFICULTY_LEVELS = ["easy", "moderate", "hard", "very_hard"] as const;
export type WorkoutDifficulty = (typeof DIFFICULTY_LEVELS)[number];

export interface WorkoutDifficultyFeedback {
  id: string;
  activityType: "guided" | "session";
  activityId: string;
  sessionIds: string[];
  difficulty: WorkoutDifficulty;
  reportedAt: string;
}

export function isWorkoutDifficultyFeedback(value: unknown): value is WorkoutDifficultyFeedback {
  if (!value || typeof value !== "object") return false;
  const feedback = value as Partial<WorkoutDifficultyFeedback>;
  return typeof feedback.id === "string" && (feedback.activityType === "guided" || feedback.activityType === "session") &&
    typeof feedback.activityId === "string" && Array.isArray(feedback.sessionIds) && feedback.sessionIds.length > 0 &&
    feedback.sessionIds.length <= 50 && feedback.sessionIds.every((id) => typeof id === "string" && id.length <= 120) &&
    DIFFICULTY_LEVELS.includes(feedback.difficulty as WorkoutDifficulty) && typeof feedback.reportedAt === "string" && Number.isFinite(Date.parse(feedback.reportedAt));
}

export function parseWorkoutDifficulty(raw: string | null): WorkoutDifficultyFeedback[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isWorkoutDifficultyFeedback).slice(0, 100) : [];
  } catch { return []; }
}

export function upsertWorkoutDifficulty(
  existing: WorkoutDifficultyFeedback[],
  value: Omit<WorkoutDifficultyFeedback, "id" | "reportedAt"> & { reportedAt?: string },
): WorkoutDifficultyFeedback[] {
  const next: WorkoutDifficultyFeedback = { ...value, id: `${value.activityType}:${value.activityId}`, reportedAt: value.reportedAt ?? new Date().toISOString() };
  return [next, ...existing.filter((item) => item.id !== next.id)].slice(0, 100);
}

export function difficultyForSession(sessionId: string, feedback: WorkoutDifficultyFeedback[]): WorkoutDifficulty | null {
  return feedback.find((entry) => entry.sessionIds.includes(sessionId))?.difficulty ?? null;
}

