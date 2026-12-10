export interface CompletedWorkoutSession {
  id: string;
  date: string;
  durationSeconds: number;
  repetitions: number;
  leftRepetitions?: number;
  rightRepetitions?: number;
  bottomAngles: number[];
  averageBottomAngle: number | null;
  depthDifferences: number[];
  trackingInterruptions: number;
  coachingFeedback: string[];
  exercise?: "squat" | "pushup" | "curl" | "jumping_jacks" | "lateral_raise" | "shoulder_press" | "high_knees" | "calf_raise";
  jointAngles?: number[];
  jointAngleMetrics?: Record<string, number[]>;
}

export const WORKOUT_SESSIONS_KEY = "formguard.completed-sessions.v1";

export interface SquatSessionMetrics {
  repetitions: number;
  bottomAngles: number[];
  trackingInterruptions: number;
  changed: boolean;
}

/** Collects real squat analyzer measurements and commits a bottom angle only when a rep completes. */
export class SquatSessionAccumulator {
  private repetitions = 0;
  private bottomAngles: number[] = [];
  private trackingInterruptions = 0;
  private lastTracking: SquatAnalysis["tracking"] | null = null;
  private currentBottomAngle: number | null = null;

  reset(): SquatSessionMetrics {
    this.repetitions = 0;
    this.bottomAngles = [];
    this.trackingInterruptions = 0;
    this.lastTracking = null;
    this.currentBottomAngle = null;
    return this.snapshot(true);
  }

  consume(analysis: SquatAnalysis): SquatSessionMetrics {
    let changed = false;
    if (this.lastTracking === "tracked" && analysis.tracking !== "tracked") {
      this.trackingInterruptions += 1;
      changed = true;
    }
    this.lastTracking = analysis.tracking;
    if (analysis.state === "BOTTOM" && analysis.tracking === "tracked" && analysis.kneeAngle !== null && analysis.confidence !== null) {
      this.currentBottomAngle = this.currentBottomAngle === null
        ? analysis.kneeAngle
        : Math.min(this.currentBottomAngle, analysis.kneeAngle);
    }
    if (analysis.tracking !== "tracked") this.currentBottomAngle = null;
    if (analysis.reps > this.repetitions) {
      if (this.currentBottomAngle !== null) this.bottomAngles = [...this.bottomAngles, this.currentBottomAngle];
      this.repetitions = analysis.reps;
      this.currentBottomAngle = null;
      changed = true;
    }
    return this.snapshot(changed);
  }

  private snapshot(changed: boolean): SquatSessionMetrics {
    return { repetitions: this.repetitions, bottomAngles: [...this.bottomAngles], trackingInterruptions: this.trackingInterruptions, changed };
  }
}

function validAngle(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 180;
}

export function isCompletedWorkoutSession(value: unknown): value is CompletedWorkoutSession {
  if (!value || typeof value !== "object") return false;
  const session = value as Partial<CompletedWorkoutSession>;
  return typeof session.id === "string" && typeof session.date === "string" && Number.isFinite(Date.parse(session.date)) &&
    Number.isFinite(session.durationSeconds) && (session.durationSeconds ?? -1) >= 0 &&
    Number.isInteger(session.repetitions) && (session.repetitions ?? -1) >= 0 &&
    (session.leftRepetitions === undefined || Number.isInteger(session.leftRepetitions) && session.leftRepetitions >= 0) &&
    (session.rightRepetitions === undefined || Number.isInteger(session.rightRepetitions) && session.rightRepetitions >= 0) &&
    Array.isArray(session.bottomAngles) && session.bottomAngles.every(validAngle) &&
    (session.averageBottomAngle === null || validAngle(session.averageBottomAngle)) &&
    Array.isArray(session.depthDifferences) && session.depthDifferences.every((angle) => validAngle(angle) && angle <= 180) &&
    Number.isInteger(session.trackingInterruptions) && (session.trackingInterruptions ?? -1) >= 0 &&
    Array.isArray(session.coachingFeedback) && session.coachingFeedback.every((message) => typeof message === "string") &&
    (session.exercise === undefined || session.exercise === "squat" || session.exercise === "pushup" || session.exercise === "curl" || session.exercise === "jumping_jacks" || session.exercise === "lateral_raise" || session.exercise === "shoulder_press" || session.exercise === "high_knees" || session.exercise === "calf_raise") &&
    (session.jointAngles === undefined || Array.isArray(session.jointAngles) && session.jointAngles.every(validAngle)) &&
    (session.jointAngleMetrics === undefined || !!session.jointAngleMetrics && typeof session.jointAngleMetrics === "object" && Object.values(session.jointAngleMetrics).every((angles) => Array.isArray(angles) && angles.every(validAngle)));
}

export function parseCompletedWorkoutSessions(raw: string | null): CompletedWorkoutSession[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isCompletedWorkoutSession).slice(0, 50);
  } catch {
    return [];
  }
}

export function summarizeAngles(angles: readonly number[]): { average: number | null; differences: number[] } {
  if (!angles.length || !angles.every(validAngle)) return { average: null, differences: [] };
  return {
    average: angles.reduce((sum, angle) => sum + angle, 0) / angles.length,
    differences: angles.slice(1).map((angle, index) => Math.abs(angle - angles[index]!)),
  };
}
import type { SquatAnalysis } from "./squatAnalyzer.ts";

