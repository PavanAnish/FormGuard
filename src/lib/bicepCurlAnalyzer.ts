import { calculateAngle, landmarkConfidence, type Point2D } from "./angleCalculator.ts";
import type { ExerciseAnalyzer } from "./exerciseAnalyzer.ts";
import type { TrackingState } from "./squatAnalyzer.ts";

export type BicepCurlState = "EXTENDED" | "CURLING" | "FLEXED" | "LOWERING";
export type BicepCurlFeedback = "Ready with arm extended" | "Curl toward your shoulder" | "Lower your forearm" | "Incomplete elbow flexion" | "Keep your upper arm steadier" | "Rep complete" | "Tracking temporarily lost" | "Arm landmarks unavailable";
export interface BicepCurlOptions {
  minLandmarkConfidence: number;
  extendedAngle: number;
  curlStartAngle: number;
  flexedAngle: number;
  lowerStartAngle: number;
  minRepDurationMs: number;
  repDebounceMs: number;
  trackingLostGraceMs: number;
  maxUpperArmDeviationDegrees: number;
}
export const DEFAULT_BICEP_CURL_OPTIONS: Readonly<BicepCurlOptions> = {
  minLandmarkConfidence: 0.55, extendedAngle: 150, curlStartAngle: 135, flexedAngle: 65,
  lowerStartAngle: 95, minRepDurationMs: 450, repDebounceMs: 600, trackingLostGraceMs: 1200,
  maxUpperArmDeviationDegrees: 30,
};
export interface BicepCurlAnalysis {
  state: BicepCurlState; reps: number; elbowAngle: number | null; upperArmDeviation: number | null;
  confidence: number | null; side: "left" | "right" | null; tracking: TrackingState; feedback: BicepCurlFeedback;
}

type CurlPoint = Point2D;
type CurlSide = { side: "left" | "right"; shoulder: CurlPoint; elbow: CurlPoint; wrist: CurlPoint; hip: CurlPoint; confidence: number };
const SIDES = { left: { shoulder: 11, elbow: 13, wrist: 15, hip: 23 }, right: { shoulder: 12, elbow: 14, wrist: 16, hip: 24 } } as const;

function selectCurlSide(landmarks: readonly (CurlPoint | undefined)[] | undefined, min: number): CurlSide | null {
  if (!landmarks) return null;
  let selected: CurlSide | null = null;
  for (const side of ["left", "right"] as const) {
    const indexes = SIDES[side];
    const shoulder = landmarks[indexes.shoulder], elbow = landmarks[indexes.elbow], wrist = landmarks[indexes.wrist], hip = landmarks[indexes.hip];
    if (!shoulder || !elbow || !wrist || !hip) continue;
    const confidence = Math.min(...[shoulder, elbow, wrist, hip].map(landmarkConfidence));
    if (confidence >= min && (!selected || confidence > selected.confidence)) selected = { side, shoulder, elbow, wrist, hip, confidence };
  }
  return selected;
}

/** Counts complete extension→flexion→extension cycles using the clearest visible arm. */
export class BicepCurlAnalyzer implements ExerciseAnalyzer<BicepCurlAnalysis> {
  private readonly options: BicepCurlOptions;
  private state: BicepCurlState = "EXTENDED";
  private reps = 0;
  private extendedEstablished = false;
  private startedAt: number | null = null;
  private lastRepAt: number | null = null;
  private lastTrackedAt: number | null = null;

  constructor(options: Partial<BicepCurlOptions> = {}) { this.options = { ...DEFAULT_BICEP_CURL_OPTIONS, ...options }; }

  processFrame(landmarks: readonly (CurlPoint | undefined)[] | undefined, timestampMs: number, aspectRatio = 1): BicepCurlAnalysis {
    const selected = Number.isFinite(timestampMs) ? selectCurlSide(landmarks, this.options.minLandmarkConfidence) : null;
    if (!selected) return this.missing(timestampMs);
    const { shoulder, elbow, wrist, hip } = selected;
    const elbowAngle = calculateAngle(shoulder, elbow, wrist, { minConfidence: this.options.minLandmarkConfidence, aspectRatio });
    const upperArmToTorso = calculateAngle(elbow, shoulder, hip, { minConfidence: this.options.minLandmarkConfidence, aspectRatio });
    if (elbowAngle === null || upperArmToTorso === null) return this.missing(timestampMs);
    // Arms hang beside the torso when these vectors point in nearly the same direction.
    const upperArmDeviation = upperArmToTorso;
    this.lastTrackedAt = timestampMs;
    let justCompleted = false;
    let incomplete = false;
    switch (this.state) {
      case "EXTENDED":
        if (elbowAngle >= this.options.extendedAngle) this.extendedEstablished = true;
        if (this.extendedEstablished && elbowAngle <= this.options.curlStartAngle && (this.lastRepAt === null || timestampMs - this.lastRepAt >= this.options.repDebounceMs)) {
          this.state = "CURLING"; this.startedAt = timestampMs;
        }
        break;
      case "CURLING":
        if (elbowAngle <= this.options.flexedAngle) this.state = "FLEXED";
        else if (elbowAngle >= this.options.extendedAngle) { incomplete = true; this.finish(); }
        break;
      case "FLEXED":
        if (elbowAngle >= this.options.lowerStartAngle) this.state = "LOWERING";
        break;
      case "LOWERING":
        if (elbowAngle <= this.options.flexedAngle) this.state = "FLEXED";
        else if (elbowAngle >= this.options.extendedAngle) {
          const duration = this.startedAt === null ? 0 : timestampMs - this.startedAt;
          if (duration >= this.options.minRepDurationMs) { this.reps += 1; this.lastRepAt = timestampMs; justCompleted = true; }
          this.finish(); this.extendedEstablished = true;
        }
        break;
    }
    const feedback: BicepCurlFeedback = justCompleted ? "Rep complete"
      : incomplete ? "Incomplete elbow flexion"
        : upperArmDeviation > this.options.maxUpperArmDeviationDegrees ? "Keep your upper arm steadier"
          : this.state === "CURLING" ? "Curl toward your shoulder"
            : this.state === "FLEXED" || this.state === "LOWERING" ? "Lower your forearm"
              : "Ready with arm extended";
    return { state: this.state, reps: this.reps, elbowAngle, upperArmDeviation, confidence: selected.confidence, side: selected.side, tracking: "tracked", feedback };
  }

  resetTracking(): BicepCurlAnalysis { this.state = "EXTENDED"; this.startedAt = null; this.extendedEstablished = false; return this.missing(this.lastTrackedAt ?? 0); }
  resetSession(): BicepCurlAnalysis {
    this.state = "EXTENDED"; this.reps = 0; this.extendedEstablished = false; this.startedAt = null; this.lastRepAt = null; this.lastTrackedAt = null;
    return this.empty("Arm landmarks unavailable");
  }
  private finish(): void { this.state = "EXTENDED"; this.startedAt = null; }
  private missing(timestampMs: number): BicepCurlAnalysis {
    const tracking: TrackingState = this.lastTrackedAt !== null && timestampMs - this.lastTrackedAt <= this.options.trackingLostGraceMs ? "tracking_lost" : "out_of_view";
    this.state = "EXTENDED"; this.startedAt = null; this.extendedEstablished = false;
    return { state: this.state, reps: this.reps, elbowAngle: null, upperArmDeviation: null, confidence: null, side: null, tracking, feedback: tracking === "tracking_lost" ? "Tracking temporarily lost" : "Arm landmarks unavailable" };
  }
  private empty(feedback: BicepCurlFeedback): BicepCurlAnalysis {
    return { state: this.state, reps: this.reps, elbowAngle: null, upperArmDeviation: null, confidence: null, side: null, tracking: "out_of_view", feedback };
  }
}
