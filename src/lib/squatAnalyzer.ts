import { calculateAngle, landmarkConfidence, type Point2D } from "./angleCalculator.ts";
import type { ExerciseAnalyzer } from "./exerciseAnalyzer.ts";

export type SquatState = "STANDING" | "DESCENDING" | "BOTTOM" | "ASCENDING";
export type TrackingState = "tracked" | "out_of_view" | "tracking_lost";
export type SquatFeedback =
  | "Standing ready"
  | "Squat movement detected"
  | "Descend further"
  | "Return to standing"
  | "Move fully into camera view"
  | "Tracking temporarily lost"
  | "Rep complete";
export type BodySide = "left" | "right";

export interface SquatLandmark extends Point2D {}

export interface SquatAnalyzerOptions {
  minLandmarkConfidence: number;
  standingAngle: number;
  descentAngle: number;
  bottomAngle: number;
  ascentAngle: number;
  minRepDurationMs: number;
  repDebounceMs: number;
  trackingLostGraceMs: number;
  trendDeadbandDegrees: number;
}

export const DEFAULT_SQUAT_OPTIONS: Readonly<SquatAnalyzerOptions> = {
  minLandmarkConfidence: 0.5,
  standingAngle: 155,
  descentAngle: 145,
  bottomAngle: 105,
  ascentAngle: 120,
  minRepDurationMs: 800,
  repDebounceMs: 750,
  trackingLostGraceMs: 1200,
  trendDeadbandDegrees: 0.35,
};

export interface SquatAnalysis {
  state: SquatState;
  reps: number;
  kneeAngle: number | null;
  confidence: number | null;
  side: BodySide | null;
  tracking: TrackingState;
  feedback: SquatFeedback;
}

const SIDE_LANDMARKS = {
  left: { hip: 23, knee: 25, ankle: 27 },
  right: { hip: 24, knee: 26, ankle: 28 },
} as const;

interface SelectedSide {
  side: BodySide;
  hip: SquatLandmark;
  knee: SquatLandmark;
  ankle: SquatLandmark;
  confidence: number;
}

export function selectSquatSide(
  landmarks: readonly (SquatLandmark | undefined)[] | undefined,
  minConfidence = DEFAULT_SQUAT_OPTIONS.minLandmarkConfidence,
): SelectedSide | null {
  if (!landmarks) return null;
  let best: SelectedSide | null = null;
  for (const side of ["left", "right"] as const) {
    const indexes = SIDE_LANDMARKS[side];
    const hip = landmarks[indexes.hip];
    const knee = landmarks[indexes.knee];
    const ankle = landmarks[indexes.ankle];
    if (!hip || !knee || !ankle) continue;
    const confidence = Math.min(landmarkConfidence(hip), landmarkConfidence(knee), landmarkConfidence(ankle));
    if (confidence < minConfidence || (best && confidence <= best.confidence)) continue;
    best = { side, hip, knee, ankle, confidence };
  }
  return best;
}

export class SquatAnalyzer implements ExerciseAnalyzer<SquatAnalysis> {
  private readonly options: SquatAnalyzerOptions;
  private state: SquatState = "STANDING";
  private reps = 0;
  private movementStartedAt: number | null = null;
  private bottomReached = false;
  private standingEstablished = false;
  private lastAngle: number | null = null;
  private lastRepAt: number | null = null;
  private lastTrackedAt: number | null = null;
  private trackingWasLost = false;

  constructor(options: Partial<SquatAnalyzerOptions> = {}) {
    this.options = { ...DEFAULT_SQUAT_OPTIONS, ...options };
  }

  processFrame(
    landmarks: readonly (SquatLandmark | undefined)[] | undefined,
    timestampMs: number,
    aspectRatio = 1,
  ): SquatAnalysis {
    if (!Number.isFinite(timestampMs)) return this.missingTracking(0);

    const selected = selectSquatSide(landmarks, this.options.minLandmarkConfidence);
    if (!selected) return this.missingTracking(timestampMs);

    const kneeAngle = calculateAngle(selected.hip, selected.knee, selected.ankle, {
      minConfidence: this.options.minLandmarkConfidence,
      aspectRatio,
    });
    if (kneeAngle === null) return this.missingTracking(timestampMs);

    this.lastTrackedAt = timestampMs;
    this.trackingWasLost = false;
    const previousAngle = this.lastAngle;
    const movingDown = previousAngle !== null && kneeAngle < previousAngle - this.options.trendDeadbandDegrees;
    const movingUp = previousAngle !== null && kneeAngle > previousAngle + this.options.trendDeadbandDegrees;
    let justCompleted = false;

    switch (this.state) {
      case "STANDING":
        if (kneeAngle >= this.options.standingAngle) this.standingEstablished = true;
        if (
          this.standingEstablished && movingDown && kneeAngle <= this.options.descentAngle &&
          (this.lastRepAt === null || timestampMs - this.lastRepAt >= this.options.repDebounceMs)
        ) {
          this.state = "DESCENDING";
          this.movementStartedAt = timestampMs;
          this.bottomReached = false;
        }
        break;
      case "DESCENDING":
        if (kneeAngle >= this.options.standingAngle) {
          this.finishMovement();
        } else if (kneeAngle <= this.options.bottomAngle) {
          this.state = "BOTTOM";
          this.bottomReached = true;
        }
        break;
      case "BOTTOM":
        if (movingUp && kneeAngle >= this.options.ascentAngle) this.state = "ASCENDING";
        break;
      case "ASCENDING":
        if (kneeAngle <= this.options.bottomAngle) {
          this.state = "BOTTOM";
        } else if (kneeAngle >= this.options.standingAngle) {
          const duration = this.movementStartedAt === null ? 0 : timestampMs - this.movementStartedAt;
          const debounced = this.lastRepAt !== null && timestampMs - this.lastRepAt < this.options.repDebounceMs;
          if (this.bottomReached && duration >= this.options.minRepDurationMs && !debounced) {
            this.reps += 1;
            this.lastRepAt = timestampMs;
            justCompleted = true;
          }
          this.finishMovement();
          this.standingEstablished = true;
        }
        break;
    }

    this.lastAngle = kneeAngle;
    const feedback: SquatFeedback = justCompleted
      ? "Rep complete"
      : this.state === "DESCENDING"
        ? kneeAngle <= 135 ? "Descend further" : "Squat movement detected"
        : this.state === "BOTTOM" || this.state === "ASCENDING"
          ? "Return to standing"
          : "Standing ready";

    return {
      state: this.state,
      reps: this.reps,
      kneeAngle,
      confidence: selected.confidence,
      side: selected.side,
      tracking: "tracked",
      feedback,
    };
  }

  resetTracking(): SquatAnalysis {
    this.resetMovement();
    this.standingEstablished = false;
    this.lastAngle = null;
    this.trackingWasLost = true;
    return this.missingTracking(this.lastTrackedAt ?? 0);
  }

  resetSession(): SquatAnalysis {
    this.state = "STANDING";
    this.reps = 0;
    this.movementStartedAt = null;
    this.bottomReached = false;
    this.standingEstablished = false;
    this.lastAngle = null;
    this.lastRepAt = null;
    this.lastTrackedAt = null;
    this.trackingWasLost = false;
    return this.emptyResult("Move fully into camera view");
  }

  private missingTracking(timestampMs: number): SquatAnalysis {
    this.resetMovement();
    this.standingEstablished = false;
    this.lastAngle = null;
    const wasRecentlyTracked = this.lastTrackedAt !== null && timestampMs - this.lastTrackedAt <= this.options.trackingLostGraceMs;
    this.trackingWasLost = this.trackingWasLost || wasRecentlyTracked;
    const tracking: TrackingState = this.trackingWasLost && wasRecentlyTracked ? "tracking_lost" : "out_of_view";
    return {
      state: this.state,
      reps: this.reps,
      kneeAngle: null,
      confidence: null,
      side: null,
      tracking,
      feedback: tracking === "tracking_lost" ? "Tracking temporarily lost" : "Move fully into camera view",
    };
  }

  private finishMovement(): void {
    this.state = "STANDING";
    this.movementStartedAt = null;
    this.bottomReached = false;
  }

  private resetMovement(): void {
    this.state = "STANDING";
    this.movementStartedAt = null;
    this.bottomReached = false;
  }

  private emptyResult(feedback: SquatFeedback): SquatAnalysis {
    return {
      state: this.state,
      reps: this.reps,
      kneeAngle: null,
      confidence: null,
      side: null,
      tracking: "out_of_view",
      feedback,
    };
  }
}
