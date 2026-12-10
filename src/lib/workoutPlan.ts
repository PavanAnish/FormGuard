export const WORKOUT_PLAN_KEY = "formguard.workout-plan.v1";

export type TrackedExerciseId =
  | "squat"
  | "pushup"
  | "curl"
  | "jumping_jacks"
  | "lateral_raise"
  | "shoulder_press"
  | "high_knees"
  | "calf_raise";

export interface PlanExercise {
  id: string;
  exerciseId: TrackedExerciseId;
  sets: number;
  targetReps: number;
  durationMinutes: number;
  restSeconds: number;
  skipped: boolean;
}

export interface PlanDay {
  weekday: number;
  title: string;
  category: string;
  restDay: boolean;
  exercises: PlanExercise[];
}

export interface WorkoutPlan {
  version: 1;
  days: PlanDay[];
  completedOn: string[];
}

export const EXERCISES: Record<TrackedExerciseId, {
  name: string;
  instructions: string;
  orientation: string;
  durationMinutes: number;
}> = {
  squat: { name: "Squat", instructions: "Stand with your full body visible. Sit your hips back, then stand tall.", orientation: "Side view", durationMinutes: 8 },
  pushup: { name: "Push-up", instructions: "Keep your head, shoulders, hips, and feet in frame. Lower with control and press back up.", orientation: "Side view", durationMinutes: 8 },
  curl: { name: "Bicep Curl", instructions: "Keep your upper body and arms visible. Curl with your elbow close to your side.", orientation: "Front or slight angle", durationMinutes: 7 },
  jumping_jacks: { name: "Jumping Jacks", instructions: "Keep your full body and feet in frame. Open and close your arms and legs.", orientation: "Front view", durationMinutes: 5 },
  lateral_raise: { name: "Lateral Raise", instructions: "Keep both arms visible. Raise your arms out to the sides and lower with control.", orientation: "Front view", durationMinutes: 7 },
  shoulder_press: { name: "Shoulder Press", instructions: "Keep your torso and hands visible. Press overhead, then return to shoulder height.", orientation: "Front view", durationMinutes: 8 },
  high_knees: { name: "High Knees", instructions: "Keep your full body and feet in frame. Alternate knee lifts at a comfortable pace.", orientation: "Front view", durationMinutes: 5 },
  calf_raise: { name: "Calf Raise", instructions: "Keep your lower legs and feet visible. Rise onto your toes, then lower your heels.", orientation: "Side view", durationMinutes: 6 },
};

const ids = Object.keys(EXERCISES) as TrackedExerciseId[];
const makeExercise = (exerciseId: TrackedExerciseId, index: number): PlanExercise => ({
  id: `${exerciseId}-${index}`,
  exerciseId, sets: 3, targetReps: 10, durationMinutes: EXERCISES[exerciseId].durationMinutes, restSeconds: 60, skipped: false,
});

export function createDefaultWorkoutPlan(): WorkoutPlan {
  const definitions: Array<[string, string, TrackedExerciseId[]]> = [
    ["Upper Body Push", "CHEST · SHOULDERS · TRICEPS", ["shoulder_press", "pushup", "lateral_raise"]],
    ["Lower Body", "LEGS · CALVES", ["squat", "calf_raise"]],
    ["Cardio & Core", "CARDIO · CONDITIONING", ["jumping_jacks", "high_knees"]],
    ["Upper Body Pull", "BACK · ARMS", ["curl"]],
    ["Full Body", "TOTAL BODY", ["squat", "pushup", "shoulder_press"]],
    ["Recovery", "REST DAY", []],
    ["Recovery", "REST DAY", []],
  ];
  return {
    version: 1,
    days: definitions.map(([title, category, exercises], weekday) => ({
      weekday, title, category, restDay: exercises.length === 0,
      exercises: exercises.map(makeExercise),
    })),
    completedOn: [],
  };
}

function validExercise(value: unknown): value is PlanExercise {
  if (!value || typeof value !== "object") return false;
  const exercise = value as Partial<PlanExercise>;
  return typeof exercise.id === "string" && ids.includes(exercise.exerciseId as TrackedExerciseId) &&
    Number.isInteger(exercise.sets) && exercise.sets! >= 1 && exercise.sets! <= 20 &&
    Number.isInteger(exercise.targetReps) && exercise.targetReps! >= 1 && exercise.targetReps! <= 500 &&
    Number.isInteger(exercise.durationMinutes) && exercise.durationMinutes! >= 1 && exercise.durationMinutes! <= 180 &&
    Number.isInteger(exercise.restSeconds) && exercise.restSeconds! >= 0 && exercise.restSeconds! <= 600 &&
    typeof exercise.skipped === "boolean";
}

export function isWorkoutPlan(value: unknown): value is WorkoutPlan {
  if (!value || typeof value !== "object") return false;
  const plan = value as Partial<WorkoutPlan>;
  return plan.version === 1 && Array.isArray(plan.days) && plan.days.length === 7 &&
    plan.days.every((day, index) => !!day && typeof day === "object" && day.weekday === index &&
      typeof day.title === "string" && day.title.length <= 80 && typeof day.category === "string" &&
      typeof day.restDay === "boolean" && Array.isArray(day.exercises) && day.exercises.length <= 20 &&
      day.exercises.every(validExercise) && (day.restDay ? day.exercises.length === 0 : day.exercises.length > 0)) &&
    Array.isArray(plan.completedOn) && plan.completedOn.every((date) => typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date));
}

export function parseWorkoutPlan(raw: string | null): WorkoutPlan {
  if (!raw) return createDefaultWorkoutPlan();
  try {
    const parsed: unknown = JSON.parse(raw);
    return isWorkoutPlan(parsed) ? parsed : createDefaultWorkoutPlan();
  } catch {
    return createDefaultWorkoutPlan();
  }
}

export function localDateKey(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function mondayOf(date = new Date()): Date {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return monday;
}

export function dateForWeekday(weekday: number, currentDate = new Date()): Date {
  const date = mondayOf(currentDate);
  date.setDate(date.getDate() + weekday);
  return date;
}

export function movePlanDay(plan: WorkoutPlan, from: number, to: number): WorkoutPlan {
  if (from === to) return plan;
  const days = plan.days.map((day) => ({ ...day, exercises: [...day.exercises] }));
  const source = days[from]!;
  const destination = days[to]!;
  if (!source.restDay && destination.restDay) {
    days[from] = { ...source, title: "Recovery", category: "REST DAY", restDay: true, exercises: [] };
    days[to] = { ...source, weekday: to };
  } else if (!source.restDay && !destination.restDay) {
    days[from] = { ...destination, weekday: from };
    days[to] = { ...source, weekday: to };
  }
  return { ...plan, days };
}
