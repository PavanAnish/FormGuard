import type { HandRaiseAnalysis } from "./handRaiseAnalyzer.ts";
import { DEFAULT_SQUAT_OPTIONS, type SquatAnalysis } from "./squatAnalyzer.ts";

export type CoachingMode = "squat" | "pushup" | "curl" | "jumping_jacks" | "lateral_raise" | "shoulder_press" | "high_knees" | "calf_raise" | "handraise";
export type CoachingCategory = "tracking" | "camera" | "movement" | "consistency" | "positive" | "test_mode";
export type ConsistencyTrend = "need_more_reps" | "building_baseline" | "more_consistent" | "less_consistent" | "similar_consistency";

export interface CoachingFeedback {
  category: CoachingCategory;
  message: string;
  priority: 1 | 2 | 3 | 4;
  eventId: number;
}

export interface MovementConsistency {
  /** Average of completed-rep bottom angles supplied by the squat analyzer. */
  averageBottomAngleDegrees: number | null;
  /** Absolute difference between the latest and previous measured bottom angles. */
  depthDifferenceDegrees: number | null;
  trend: ConsistencyTrend;
  measuredReps: number;
}

export interface CoachingSnapshot {
  feedback: CoachingFeedback;
  consistency: MovementConsistency;
  alignment: "Alignment unavailable";
}

const PRIORITY: Record<CoachingCategory, CoachingFeedback["priority"]> = {
  tracking: 1,
  camera: 2,
  movement: 3,
  consistency: 3,
  positive: 4,
  test_mode: 4,
};

const INITIAL_FEEDBACK: CoachingFeedback = {
  category: "tracking",
  message: "Move fully into camera view",
  priority: 1,
  eventId: 1,
};

const INITIAL_CONSISTENCY: MovementConsistency = {
  averageBottomAngleDegrees: null,
  depthDifferenceDegrees: null,
  trend: "need_more_reps",
  measuredReps: 0,
};

export const COACHING_FEEDBACK_COOLDOWN_MS = 2800;
export const MIN_COACHING_CONFIDENCE = DEFAULT_SQUAT_OPTIONS.minLandmarkConfidence;
export const CAMERA_POSITION_CONFIDENCE = 0.68;

export class CoachingEngine {
  private mode: CoachingMode;
  private feedback: CoachingFeedback = INITIAL_FEEDBACK;
  private consistency: MovementConsistency = INITIAL_CONSISTENCY;
  private readonly bottomAngles: number[] = [];
  private readonly depthDifferences: number[] = [];
  private currentRepBottomAngle: number | null = null;
  private previousSquatState: SquatAnalysis["state"] | null = null;
  private previousSquatReps = 0;
  private lastFeedbackEventAt = Number.NEGATIVE_INFINITY;
  private readonly cooldownMs: number;

  constructor(mode: CoachingMode = "squat", cooldownMs = COACHING_FEEDBACK_COOLDOWN_MS) {
    this.mode = mode;
    this.cooldownMs = cooldownMs;
  }

  setMode(mode: CoachingMode): CoachingSnapshot {
    if (mode !== this.mode) {
      this.clearMeasurements();
      this.feedback = {
        category: "tracking",
        message: "Move fully into camera view",
        priority: 1,
        eventId: this.feedback.eventId + 1,
      };
      this.lastFeedbackEventAt = performanceNow();
    }
    this.mode = mode;
    return this.snapshot();
  }

  consumeSquat(analysis: SquatAnalysis, nowMs = performanceNow(), depthThresholdDegrees = DEFAULT_SQUAT_OPTIONS.bottomAngle): CoachingSnapshot {
    if (this.mode !== "squat") return this.snapshot();

    const reliable = analysis.tracking === "tracked" && analysis.kneeAngle !== null &&
      analysis.confidence !== null && analysis.confidence >= MIN_COACHING_CONFIDENCE;
    const repCompleted = analysis.reps > this.previousSquatReps;
    if (reliable && analysis.state === "BOTTOM") {
      this.currentRepBottomAngle = this.currentRepBottomAngle === null
        ? analysis.kneeAngle
        : Math.min(this.currentRepBottomAngle, analysis.kneeAngle!);
    }
    if (repCompleted) this.recordCompletedRep(this.currentRepBottomAngle);
    if (!reliable) this.currentRepBottomAngle = null;

    let candidate: Pick<CoachingFeedback, "category" | "message">;
    if (analysis.tracking !== "tracked" || analysis.kneeAngle === null || analysis.confidence === null || analysis.confidence < MIN_COACHING_CONFIDENCE) {
      candidate = {
        category: "tracking",
        message: analysis.tracking === "out_of_view" ? "Move fully into camera view" : "Tracking temporarily lost",
      };
    } else if (analysis.confidence < CAMERA_POSITION_CONFIDENCE) {
      candidate = { category: "camera", message: "Reposition camera for clearer hip, knee and ankle visibility" };
    } else if (repCompleted) {
      candidate = { category: "positive", message: "Rep completed. Keep your next rep controlled." };
    } else if (this.previousSquatState === "DESCENDING" && analysis.state === "STANDING") {
      candidate = { category: "movement", message: "Incomplete rep. Reach the configured depth before standing." };
    } else if (analysis.state === "DESCENDING") {
      candidate = analysis.kneeAngle > depthThresholdDegrees
        ? { category: "movement", message: `Descend further toward the configured ${depthThresholdDegrees}° depth threshold` }
        : { category: "movement", message: "Squat movement detected" };
    } else if (analysis.state === "BOTTOM") {
      candidate = analysis.kneeAngle <= depthThresholdDegrees
        ? { category: "movement", message: "Depth threshold reached. Return to standing." }
        : { category: "movement", message: "Squat movement detected" };
    } else if (analysis.state === "ASCENDING") {
      candidate = { category: "movement", message: "Return to standing" };
    } else if (this.consistency.depthDifferenceDegrees !== null) {
      candidate = { category: "consistency", message: this.consistencyMessage() };
    } else {
      candidate = { category: "positive", message: "Stand tall to begin your next rep." };
    }

    this.setFeedback(candidate, nowMs);
    this.previousSquatState = analysis.state;
    this.previousSquatReps = analysis.reps;
    return this.snapshot();
  }

  consumeHandRaise(analysis: HandRaiseAnalysis, nowMs = performanceNow()): CoachingSnapshot {
    if (this.mode !== "handraise") return this.snapshot();
    let candidate: Pick<CoachingFeedback, "category" | "message">;
    if (analysis.tracking !== "tracked" || analysis.confidence === null || analysis.confidence < MIN_COACHING_CONFIDENCE) {
      candidate = {
        category: "tracking",
        message: analysis.tracking === "out_of_view" ? "Move fully into camera view" : "Tracking temporarily lost",
      };
    } else if (analysis.confidence < CAMERA_POSITION_CONFIDENCE) {
      candidate = { category: "camera", message: "Center shoulders and wrists in camera view" };
    } else {
      candidate = { category: "test_mode", message: "HandRaise tracking active." };
    }
    this.setFeedback(candidate, nowMs);
    return this.snapshot();
  }

  reset(): CoachingSnapshot {
    this.clearMeasurements();
    this.feedback = { ...INITIAL_FEEDBACK, eventId: this.feedback.eventId + 1 };
    this.lastFeedbackEventAt = Number.NEGATIVE_INFINITY;
    return this.snapshot();
  }

  snapshot(): CoachingSnapshot {
    return {
      feedback: this.feedback,
      consistency: this.consistency,
      alignment: "Alignment unavailable",
    };
  }

  private recordCompletedRep(bottomAngle: number | null): void {
    if (bottomAngle === null || !Number.isFinite(bottomAngle)) return;
    const previous = this.bottomAngles.at(-1);
    this.bottomAngles.push(bottomAngle);
    const difference = previous === undefined ? null : Math.abs(bottomAngle - previous);
    if (difference !== null) this.depthDifferences.push(difference);
    const latestDifference = this.depthDifferences.at(-1) ?? null;
    const previousDifference = this.depthDifferences.at(-2) ?? null;
    const trend: ConsistencyTrend = latestDifference === null
      ? "need_more_reps"
      : previousDifference === null
        ? "building_baseline"
        : latestDifference < previousDifference - 2
          ? "more_consistent"
          : latestDifference > previousDifference + 2
            ? "less_consistent"
            : "similar_consistency";
    this.consistency = {
      averageBottomAngleDegrees: this.bottomAngles.reduce((sum, angle) => sum + angle, 0) / this.bottomAngles.length,
      depthDifferenceDegrees: latestDifference,
      trend,
      measuredReps: this.bottomAngles.length,
    };
    this.currentRepBottomAngle = null;
  }

  private clearMeasurements(): void {
    this.consistency = INITIAL_CONSISTENCY;
    this.bottomAngles.length = 0;
    this.depthDifferences.length = 0;
    this.currentRepBottomAngle = null;
    this.previousSquatState = null;
    this.previousSquatReps = 0;
  }

  private consistencyMessage(): string {
    switch (this.consistency.trend) {
      case "building_baseline": return "Measured depths recorded. Another rep will establish a consistency trend.";
      case "more_consistent": return "Your measured squat depths are becoming more consistent.";
      case "less_consistent": return "Your measured squat depths are varying more between reps.";
      case "similar_consistency": return "Your measured squat depth variation is staying similar.";
      default: return "Complete another measured rep to compare depth.";
    }
  }

  private setFeedback(candidate: Pick<CoachingFeedback, "category" | "message">, nowMs: number): void {
    const priority = PRIORITY[candidate.category];
    const unchanged = this.feedback.category === candidate.category && this.feedback.message === candidate.message;
    if (unchanged) return;
    const urgent = priority < this.feedback.priority;
    const canEmit = urgent || nowMs - this.lastFeedbackEventAt >= this.cooldownMs;
    if (canEmit) this.lastFeedbackEventAt = nowMs;
    this.feedback = {
      ...candidate,
      priority,
      eventId: this.feedback.eventId + (canEmit ? 1 : 0),
    };
  }
}

export interface VoiceGateState {
  message: string | null;
  spokenAt: number;
}

export function shouldSpeakFeedback(
  enabled: boolean,
  feedback: CoachingFeedback,
  previous: VoiceGateState,
  nowMs: number,
  cooldownMs = 6500,
): boolean {
  if (!enabled || feedback.eventId <= 0 || feedback.message === previous.message) return false;
  if (previous.message !== null && nowMs - previous.spokenAt < cooldownMs) return false;
  return true;
}

function performanceNow(): number {
  return typeof performance === "undefined" ? Date.now() : performance.now();
}
