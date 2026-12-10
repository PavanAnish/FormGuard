import {
  createDefaultWorkoutPlan,
  EXERCISES,
  type TrackedExerciseId,
  type WorkoutPlan,
} from "./workoutPlan.ts";

export const FITNESS_PROFILE_KEY = "formguard.fitness-profile.v1";

export type FitnessExperience = "beginner" | "intermediate" | "advanced" | "";
export type FitnessGoal = "general_fitness" | "strength" | "endurance" | "consistency" | "";
export type FitnessEquipment = "no_equipment" | "dumbbells" | "resistance_bands";

export interface FitnessProfile {
  version: 1;
  experience: FitnessExperience;
  goal: FitnessGoal;
  equipment: FitnessEquipment[];
  workoutMinutes: 10 | 20 | 30 | 45;
  preferredDays: number[];
  restrictions: string[];
}

export function emptyFitnessProfile(): FitnessProfile {
  return { version: 1, experience: "", goal: "", equipment: [], workoutMinutes: 20, preferredDays: [], restrictions: [] };
}

const experiences: FitnessExperience[] = ["", "beginner", "intermediate", "advanced"];
const goals: FitnessGoal[] = ["", "general_fitness", "strength", "endurance", "consistency"];
const equipmentOptions: FitnessEquipment[] = ["no_equipment", "dumbbells", "resistance_bands"];
const durations = [10, 20, 30, 45];

export function isFitnessProfile(value: unknown): value is FitnessProfile {
  if (!value || typeof value !== "object") return false;
  const profile = value as Partial<FitnessProfile>;
  return profile.version === 1 && experiences.includes(profile.experience as FitnessExperience) &&
    goals.includes(profile.goal as FitnessGoal) && Array.isArray(profile.equipment) &&
    profile.equipment.every((item) => equipmentOptions.includes(item)) &&
    durations.includes(profile.workoutMinutes as number) && Array.isArray(profile.preferredDays) &&
    profile.preferredDays.every((day) => Number.isInteger(day) && day >= 0 && day <= 6) &&
    new Set(profile.preferredDays).size === profile.preferredDays.length && Array.isArray(profile.restrictions) &&
    profile.restrictions.length <= 30 && profile.restrictions.every((item) => typeof item === "string" && item.trim().length <= 80);
}

export function parseFitnessProfile(raw: string | null): FitnessProfile {
  if (!raw) return emptyFitnessProfile();
  try {
    const value: unknown = JSON.parse(raw);
    return isFitnessProfile(value) ? value : emptyFitnessProfile();
  } catch {
    return emptyFitnessProfile();
  }
}

export function isFitnessProfileComplete(profile: FitnessProfile): boolean {
  return !!profile.experience && !!profile.goal && profile.equipment.length > 0 && profile.preferredDays.length > 0;
}

const DAY_TEMPLATES = [
  ["Upper Body Push", "CHEST · SHOULDERS · TRICEPS", ["shoulder_press", "pushup", "lateral_raise"]],
  ["Lower Body", "LEGS · CALVES", ["squat", "calf_raise"]],
  ["Cardio & Core", "CARDIO · CONDITIONING", ["jumping_jacks", "high_knees"]],
  ["Upper Body Pull", "BACK · ARMS", ["curl"]],
  ["Full Body", "TOTAL BODY", ["squat", "pushup", "shoulder_press"]],
] as const satisfies ReadonlyArray<readonly [string, string, readonly TrackedExerciseId[]]>;

const RESTRICTION_MATCHES: Partial<Record<TrackedExerciseId, string[]>> = {
  squat: ["squat", "squats"], pushup: ["push-up", "push up", "pushups", "push ups"],
  curl: ["curl", "curls", "bicep curl", "bicep curls"], jumping_jacks: ["jumping jack", "jumping jacks"],
  lateral_raise: ["lateral raise", "lateral raises"], shoulder_press: ["shoulder press", "shoulder presses"],
  high_knees: ["high knee", "high knees"], calf_raise: ["calf raise", "calf raises"],
};

function exerciseIsRestricted(id: TrackedExerciseId, restrictions: string[]) {
  const names = [EXERCISES[id].name.toLowerCase(), ...(RESTRICTION_MATCHES[id] ?? [])];
  return restrictions.some((restriction) => {
    const normalized = restriction.trim().toLowerCase();
    return normalized.length >= 3 && names.includes(normalized);
  });
}

function goalLabel(goal: FitnessGoal) {
  return goal === "strength" ? "STRENGTH" : goal === "endurance" ? "ENDURANCE" : goal === "consistency" ? "CONSISTENCY" : "GENERAL FITNESS";
}

/** Makes an editable plan from saved preferences; it never adds unsupported movements. */
export function createPersonalizedWorkoutPlan(profile: FitnessProfile): WorkoutPlan {
  const plan = createDefaultWorkoutPlan();
  const weekdays = profile.preferredDays.length ? [...profile.preferredDays].sort((a, b) => a - b) : [0, 1, 2, 3, 4];
  const daily = profile.experience === "advanced" ? { sets: 4, reps: 10 } : profile.experience === "intermediate" ? { sets: 3, reps: 10 } : { sets: 2, reps: 8 };
  const blocked = profile.restrictions;
  plan.days = plan.days.map((day) => ({ ...day, restDay: true, title: "Recovery", category: "REST DAY", exercises: [] }));

  weekdays.slice(0, 5).forEach((weekday, index) => {
    const [baseTitle, , templateIds] = DAY_TEMPLATES[index % DAY_TEMPLATES.length]!;
    const equipmentLabel = profile.equipment.includes("dumbbells") ? "DUMBBELLS" : profile.equipment.includes("resistance_bands") ? "RESISTANCE BANDS" : "BODYWEIGHT";
    const available = templateIds.filter((id) => !exerciseIsRestricted(id, blocked));
    const selected: TrackedExerciseId[] = [];
    let estimated = 0;
    for (const id of available) {
      const restMinutes = Math.ceil(daily.sets * 60 / 60);
      const moveMinutes = EXERCISES[id].durationMinutes;
      if (selected.length && estimated + moveMinutes + restMinutes > profile.workoutMinutes) continue;
      selected.push(id);
      estimated += moveMinutes + restMinutes;
      if (estimated >= profile.workoutMinutes) break;
    }
    if (!selected.length && available.length) selected.push(available[0]!);
    const day = plan.days[weekday]!;
    plan.days[weekday] = {
      weekday, title: baseTitle, category: `${goalLabel(profile.goal)} · ${equipmentLabel} · ${baseTitle.toUpperCase()}`, restDay: selected.length === 0,
      exercises: selected.map((exerciseId, exerciseIndex) => ({
        id: `profile-${weekday}-${exerciseId}-${exerciseIndex}`, exerciseId, sets: daily.sets, targetReps: daily.reps,
        durationMinutes: EXERCISES[exerciseId].durationMinutes, restSeconds: 60, skipped: false,
      })),
    };
    if (!selected.length) {
      plan.days[weekday] = { ...day, weekday, title: "Recovery", category: "REST DAY", restDay: true, exercises: [] };
    }
  });

  return plan;
}
