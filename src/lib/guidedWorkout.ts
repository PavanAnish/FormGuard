import {
  dateForWeekday,
  EXERCISES,
  localDateKey,
  parseWorkoutPlan,
  WORKOUT_PLAN_KEY,
  type TrackedExerciseId,
  type WorkoutPlan,
} from "./workoutPlan.ts";
import type { CompletedWorkoutSession } from "./workoutSessions.ts";

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;

export const GUIDED_WORKOUTS_KEY = "formguard.guided-workouts.v1";
export const ACTIVE_GUIDED_CONTEXT_KEY = "formguard.active-guided.v1";

export interface ActiveGuidedContext {
  guidedRunId: string;
  weekday: number;
  planExerciseId: string | null;
  setNumber: number | null;
  exerciseId: TrackedExerciseId;
  title: string;
}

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

export interface CompleteGuidedFromLiveInput {
  guidedRunId: string;
  weekday: number;
  planExerciseId?: string | null;
  setNumber?: number | null;
  session: CompletedWorkoutSession;
  records: GuidedWorkoutRecord[];
  plan: WorkoutPlan;
  now?: Date;
}

/**
 * Records a completed Live Training session onto the matching guided workout run
 * and marks both the guided run and the workout plan day as completed.
 */
export function applyLiveSessionToGuidedAndPlan({
  guidedRunId,
  weekday,
  planExerciseId,
  setNumber,
  session,
  records,
  plan,
  now = new Date(),
}: CompleteGuidedFromLiveInput): {
  records: GuidedWorkoutRecord[];
  plan: WorkoutPlan;
  updatedRun: GuidedWorkoutRecord | null;
} {
  if (!session.exercise || !(session.exercise in EXERCISES)) {
    return { records, plan, updatedRun: null };
  }
  const exerciseId = session.exercise as TrackedExerciseId;
  const safeWeekday = Number.isInteger(weekday) && weekday >= 0 && weekday <= 6 ? weekday : 0;
  const day = plan.days[safeWeekday];
  const matchedPlanExercise =
    day?.exercises.find((item) => item.id === planExerciseId) ??
    day?.exercises.find((item) => item.exerciseId === exerciseId && !item.skipped) ??
    day?.exercises.find((item) => item.exerciseId === exerciseId);

  const existing = records.find((record) => record.id === guidedRunId);
  const baseRun: GuidedWorkoutRecord = existing ?? {
    id: guidedRunId,
    title: day?.title ?? EXERCISES[exerciseId].name,
    weekday: safeWeekday,
    startedAt: session.date,
    completedAt: null,
    status: "in_progress",
    sets: [],
    skippedExercises: [],
  };

  const resolvedPlanExerciseId = matchedPlanExercise?.id ?? planExerciseId ?? `${exerciseId}-day-${safeWeekday}`;
  const alreadyRecorded = baseRun.sets.some((entry) => entry.id === session.id);
  const nextSetNumber =
    typeof setNumber === "number" && Number.isInteger(setNumber) && setNumber >= 1
      ? setNumber
      : baseRun.sets.filter((entry) => entry.planExerciseId === resolvedPlanExerciseId).length + 1;

  const setResult: GuidedSetResult = {
    id: session.id,
    planExerciseId: resolvedPlanExerciseId,
    exerciseId,
    setNumber: nextSetNumber,
    targetReps: matchedPlanExercise?.targetReps ?? Math.max(1, session.repetitions || 10),
    actualReps: session.repetitions,
    durationSeconds: session.durationSeconds,
    trackingInterruptions: session.trackingInterruptions,
    completedAt: session.date,
  };

  const updatedRun: GuidedWorkoutRecord = {
    ...baseRun,
    status: "completed",
    completedAt: session.date,
    sets: alreadyRecorded ? baseRun.sets : [...baseRun.sets, setResult],
  };

  const nextRecords = [updatedRun, ...records.filter((record) => record.id !== updatedRun.id)].slice(0, 50);
  const completedDateKey = localDateKey(dateForWeekday(safeWeekday, now));
  const nextPlan: WorkoutPlan = {
    ...plan,
    completedOn: [...new Set([...plan.completedOn, completedDateKey])].slice(-120),
  };

  return { records: nextRecords, plan: nextPlan, updatedRun };
}

/**
 * Persists a completed Live Training session into Guided Workouts and Workout Plan storage.
 */
export function persistLiveSessionToGuidedAndPlan(
  storage: Storage,
  params: Omit<CompleteGuidedFromLiveInput, "records" | "plan">,
): GuidedWorkoutRecord | null {
  try {
    const records = parseGuidedWorkouts(storage.getItem(GUIDED_WORKOUTS_KEY));
    const plan = parseWorkoutPlan(storage.getItem(WORKOUT_PLAN_KEY));
    const result = applyLiveSessionToGuidedAndPlan({ ...params, records, plan });
    if (!result.updatedRun) return null;
    storage.setItem(GUIDED_WORKOUTS_KEY, JSON.stringify(result.records));
    storage.setItem(WORKOUT_PLAN_KEY, JSON.stringify(result.plan));
    clearActiveGuidedContext(storage);
    return result.updatedRun;
  } catch {
    return null;
  }
}

export function writeActiveGuidedContext(storage: Storage, context: ActiveGuidedContext): void {
  try {
    storage.setItem(ACTIVE_GUIDED_CONTEXT_KEY, JSON.stringify(context));
  } catch { /* Ignore storage errors. */ }
}

export function clearActiveGuidedContext(storage: Storage): void {
  try {
    storage.removeItem(ACTIVE_GUIDED_CONTEXT_KEY);
  } catch { /* Ignore storage errors. */ }
}

export function readActiveGuidedContext(storage: Storage): ActiveGuidedContext | null {
  try {
    const raw = storage.getItem(ACTIVE_GUIDED_CONTEXT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ActiveGuidedContext>;
    if (
      !parsed ||
      typeof parsed.guidedRunId !== "string" ||
      !Number.isInteger(parsed.weekday) ||
      (parsed.weekday ?? -1) < 0 ||
      (parsed.weekday ?? 7) > 6 ||
      typeof parsed.exerciseId !== "string" ||
      !(parsed.exerciseId in EXERCISES)
    ) {
      return null;
    }
    return {
      guidedRunId: parsed.guidedRunId,
      weekday: parsed.weekday!,
      planExerciseId: typeof parsed.planExerciseId === "string" ? parsed.planExerciseId : null,
      setNumber: typeof parsed.setNumber === "number" && Number.isInteger(parsed.setNumber) ? parsed.setNumber : null,
      exerciseId: parsed.exerciseId as TrackedExerciseId,
      title: typeof parsed.title === "string" ? parsed.title : EXERCISES[parsed.exerciseId as TrackedExerciseId].name,
    };
  } catch {
    return null;
  }
}

export interface NextWorkoutRecommendation {
  source: "guided" | "plan";
  weekday: number;
  weekdayLabel: string;
  dayTitle: string;
  exerciseId: TrackedExerciseId;
  exerciseName: string;
  planExerciseId: string;
  sets: number;
  targetReps: number;
  nextSetNumber: number;
  guidedRunId: string | null;
  isToday: boolean;
}

/**
 * Determines the next workout/exercise to show and track in Live Training
 * based on any active guided workout and the user's saved workout plan.
 */
export function getNextWorkoutFromPlanAndGuided({
  plan,
  records,
  activeContext,
  now = new Date(),
}: {
  plan: WorkoutPlan;
  records: GuidedWorkoutRecord[];
  activeContext?: ActiveGuidedContext | null;
  now?: Date;
}): NextWorkoutRecommendation | null {
  const todayWeekday = (now.getDay() + 6) % 7;

  // 1. Check active guided run (either passed in or any in_progress run)
  const activeRun =
    (activeContext ? records.find((record) => record.id === activeContext.guidedRunId) : undefined) ??
    records.find((record) => record.status === "in_progress");

  if (activeRun && activeRun.status === "in_progress") {
    const day = plan.days[activeRun.weekday];
    const activeExercises = day?.exercises.filter(
      (exercise) => !exercise.skipped && !activeRun.skippedExercises.includes(exercise.id),
    ) ?? [];
    for (const exercise of activeExercises) {
      const doneSets = activeRun.sets.filter((entry) => entry.planExerciseId === exercise.id).length;
      if (doneSets < exercise.sets) {
        return {
          source: "guided",
          weekday: activeRun.weekday,
          weekdayLabel: WEEKDAYS[activeRun.weekday] ?? "Today",
          dayTitle: day?.title ?? activeRun.title,
          exerciseId: exercise.exerciseId,
          exerciseName: EXERCISES[exercise.exerciseId].name,
          planExerciseId: exercise.id,
          sets: exercise.sets,
          targetReps: exercise.targetReps,
          nextSetNumber: doneSets + 1,
          guidedRunId: activeRun.id,
          isToday: activeRun.weekday === todayWeekday,
        };
      }
    }
  }

  // 2. If a guided session just completed on a specific weekday, check if there is another exercise
  //    in that day or advance to the next upcoming workout day in the plan.
  const startOffset =
    activeContext && records.find((r) => r.id === activeContext.guidedRunId)?.status === "completed"
      ? ((activeContext.weekday - todayWeekday + 7) % 7) + 1
      : 0;

  for (let offset = startOffset; offset < startOffset + 7; offset += 1) {
    const weekday = (todayWeekday + offset) % 7;
    const day = plan.days[weekday];
    if (!day || day.restDay) continue;
    const dateKey = localDateKey(dateForWeekday(weekday, now));
    const alreadyDone = plan.completedOn.includes(dateKey);
    if (alreadyDone && offset === 0) continue;

    const firstExercise = day.exercises.find((exercise) => !exercise.skipped);
    if (!firstExercise) continue;

    return {
      source: "plan",
      weekday,
      weekdayLabel: WEEKDAYS[weekday] ?? "Workout",
      dayTitle: day.title,
      exerciseId: firstExercise.exerciseId,
      exerciseName: EXERCISES[firstExercise.exerciseId].name,
      planExerciseId: firstExercise.id,
      sets: firstExercise.sets,
      targetReps: firstExercise.targetReps,
      nextSetNumber: 1,
      guidedRunId: null,
      isToday: weekday === todayWeekday,
    };
  }

  return null;
}

