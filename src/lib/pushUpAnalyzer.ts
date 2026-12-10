import { calculateAngle, landmarkConfidence, type Point2D } from "./angleCalculator.ts";
import type { ExerciseAnalyzer } from "./exerciseAnalyzer.ts";
import type { TrackingState } from "./squatAnalyzer.ts";

export type PushUpState = "TOP" | "DESCENDING" | "BOTTOM" | "ASCENDING";
export type PushUpFeedback = "Ready at top" | "Lower with controlled elbow bend" | "Push back to the top" | "Incomplete elbow movement" | "Keep a straighter body line" | "Rep complete" | "Tracking temporarily lost" | "Side view unavailable";
export interface PushUpOptions {
  minLandmarkConfidence: number;
  topAngle: number;
  descentAngle: number;
  bottomAngle: number;
  ascentAngle: number;
  minRepDurationMs: number;
  repDebounceMs: number;
  trackingLostGraceMs: number;
  bodyLineMinAngle: number;
  sideViewMaxShoulderWidthRatio: number;
}
export const DEFAULT_PUSH_UP_OPTIONS: Readonly<PushUpOptions> = {
  minLandmarkConfidence: 0.55, topAngle: 155, descentAngle: 140, bottomAngle: 100, ascentAngle: 120,
  minRepDurationMs: 500, repDebounceMs: 650, trackingLostGraceMs: 1200, bodyLineMinAngle: 150, sideViewMaxShoulderWidthRatio: 0.75,
};
export interface PushUpAnalysis {
  state: PushUpState; reps: number; elbowAngle: number | null; bodyLineAngle: number | null;
  confidence: number | null; side: "left" | "right" | null; tracking: TrackingState; feedback: PushUpFeedback;
}

const SIDES = { left: { shoulder: 11, elbow: 13, wrist: 15, hip: 23, ankle: 27 }, right: { shoulder: 12, elbow: 14, wrist: 16, hip: 24, ankle: 28 } } as const;
type PushPoint = Point2D;
type SidePoints = { side: "left" | "right"; shoulder: PushPoint; elbow: PushPoint; wrist: PushPoint; hip: PushPoint; ankle: PushPoint; confidence: number };
const selectedAxisX = (a: Point2D, b: Point2D) => b.x - a.x;
const selectedAxisY = (a: Point2D, b: Point2D) => b.y - a.y;

function selectSide(landmarks: readonly (PushPoint | undefined)[] | undefined, min: number): SidePoints | null {
  if (!landmarks) return null;
  let best: SidePoints | null = null;
  for (const side of ["left", "right"] as const) {
    const ids = SIDES[side];
    const shoulder = landmarks[ids.shoulder], elbow = landmarks[ids.elbow], wrist = landmarks[ids.wrist], hip = landmarks[ids.hip], ankle = landmarks[ids.ankle];
    if (!shoulder || !elbow || !wrist || !hip || !ankle) continue;
    const confidence = Math.min(...[shoulder, elbow, wrist, hip, ankle].map(landmarkConfidence));
    if (confidence >= min && (!best || confidence > best.confidence)) best = { side, shoulder, elbow, wrist, hip, ankle, confidence };
  }
  return best;
}

/** Side-view push-up counter. A repetition requires a visible top→bottom→top cycle. */
export class PushUpAnalyzer implements ExerciseAnalyzer<PushUpAnalysis> {
  private readonly options: PushUpOptions;
  private state: PushUpState = "TOP";
  private reps = 0;
  private topEstablished = false;
  private startedAt: number | null = null;
  private lastRepAt: number | null = null;
  private lastTrackedAt: number | null = null;

  constructor(options: Partial<PushUpOptions> = {}) { this.options = { ...DEFAULT_PUSH_UP_OPTIONS, ...options }; }

  processFrame(landmarks: readonly (PushPoint | undefined)[] | undefined, timestampMs: number, aspectRatio = 1): PushUpAnalysis {
    const selected = Number.isFinite(timestampMs) ? selectSide(landmarks, this.options.minLandmarkConfidence) : null;
    if (!selected) return this.missing(timestampMs);
    if (!this.hasSideView(landmarks, aspectRatio)) return this.unavailable();
    const elbowAngle = calculateAngle(selected.shoulder, selected.elbow, selected.wrist, { minConfidence: this.options.minLandmarkConfidence, aspectRatio });
    const bodyLineAngle = calculateAngle(selected.shoulder, selected.hip, selected.ankle, { minConfidence: this.options.minLandmarkConfidence, aspectRatio });
    if (elbowAngle === null || bodyLineAngle === null) return this.missing(timestampMs);
    this.lastTrackedAt = timestampMs;
    let justCompleted = false;
    let incompleteMovement = false;
    switch (this.state) {
      case "TOP":
        if (elbowAngle >= this.options.topAngle) this.topEstablished = true;
        if (this.topEstablished && elbowAngle <= this.options.descentAngle && (this.lastRepAt === null || timestampMs - this.lastRepAt >= this.options.repDebounceMs)) {
          this.state = "DESCENDING"; this.startedAt = timestampMs;
        }
        break;
      case "DESCENDING":
        if (elbowAngle <= this.options.bottomAngle) this.state = "BOTTOM";
        else if (elbowAngle >= this.options.topAngle) { incompleteMovement = true; this.finish(); }
        break;
      case "BOTTOM":
        if (elbowAngle >= this.options.ascentAngle) this.state = "ASCENDING";
        break;
      case "ASCENDING":
        if (elbowAngle <= this.options.bottomAngle) this.state = "BOTTOM";
        else if (elbowAngle >= this.options.topAngle) {
          const duration = this.startedAt === null ? 0 : timestampMs - this.startedAt;
          if (duration >= this.options.minRepDurationMs) { this.reps += 1; this.lastRepAt = timestampMs; justCompleted = true; }
          this.finish(); this.topEstablished = true;
        }
        break;
    }
    const feedback: PushUpFeedback = justCompleted ? "Rep complete"
      : incompleteMovement ? "Incomplete elbow movement"
      : bodyLineAngle < this.options.bodyLineMinAngle ? "Keep a straighter body line"
        : this.state === "DESCENDING" ? "Lower with controlled elbow bend"
          : this.state === "BOTTOM" || this.state === "ASCENDING" ? "Push back to the top"
            : "Ready at top";
    return { state: this.state, reps: this.reps, elbowAngle, bodyLineAngle, confidence: selected.confidence, side: selected.side, tracking: "tracked", feedback };
  }

  resetTracking(): PushUpAnalysis { this.state = "TOP"; this.startedAt = null; this.topEstablished = false; return this.missing(this.lastTrackedAt ?? 0); }
  resetSession(): PushUpAnalysis { this.state = "TOP"; this.reps = 0; this.topEstablished = false; this.startedAt = null; this.lastRepAt = null; this.lastTrackedAt = null; return this.empty("Side view unavailable"); }
  private finish(): void { this.state = "TOP"; this.startedAt = null; }
  private hasSideView(landmarks: readonly (PushPoint | undefined)[] | undefined, aspectRatio: number): boolean {
    if (!landmarks) return false;
    const leftShoulder = landmarks[11], rightShoulder = landmarks[12], leftAnkle = landmarks[27], rightAnkle = landmarks[28];
    if (![leftShoulder, rightShoulder, leftAnkle, rightAnkle].every((point) => landmarkConfidence(point) >= this.options.minLandmarkConfidence)) return true;
    const shoulderWidth = Math.abs(leftShoulder!.x - rightShoulder!.x) * aspectRatio;
    const bodyProjection = Math.hypot((selectedAxisX(leftShoulder!, rightAnkle!) * aspectRatio), selectedAxisY(leftShoulder!, rightAnkle!));
    return bodyProjection > 0 && shoulderWidth / bodyProjection <= this.options.sideViewMaxShoulderWidthRatio;
  }
  private unavailable(): PushUpAnalysis {
    this.state = "TOP"; this.startedAt = null; this.topEstablished = false;
    return { state: this.state, reps: this.reps, elbowAngle: null, bodyLineAngle: null, confidence: null, side: null, tracking: "out_of_view", feedback: "Side view unavailable" };
  }
  private missing(timestampMs: number): PushUpAnalysis {
    const tracking: TrackingState = this.lastTrackedAt !== null && timestampMs - this.lastTrackedAt <= this.options.trackingLostGraceMs ? "tracking_lost" : "out_of_view";
    this.state = "TOP"; this.startedAt = null; this.topEstablished = false;
    return { state: this.state, reps: this.reps, elbowAngle: null, bodyLineAngle: null, confidence: null, side: null, tracking, feedback: tracking === "tracking_lost" ? "Tracking temporarily lost" : "Side view unavailable" };
  }
  private empty(feedback: PushUpFeedback): PushUpAnalysis { return { state: this.state, reps: this.reps, elbowAngle: null, bodyLineAngle: null, confidence: null, side: null, tracking: "out_of_view", feedback }; }
}
