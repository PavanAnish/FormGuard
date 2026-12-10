import { calculateAngle, landmarkConfidence, type Point2D } from "./angleCalculator.ts";
import type { ExerciseAnalyzer } from "./exerciseAnalyzer.ts";
import type { TrackingState } from "./squatAnalyzer.ts";

export type JumpingJackState = "CLOSED" | "OPENING" | "OPEN" | "CLOSING";
export type JumpingJackFeedback = "Ready to begin" | "Raise arms higher" | "Separate feet further" | "Return arms and feet together" | "Incomplete jumping jack" | "Rep complete" | "Tracking temporarily lost" | "Front view unavailable";
export interface JumpingJackOptions {
  minLandmarkConfidence: number; armOpenAngle: number; armCloseAngle: number; legOpenAngle: number; legCloseAngle: number;
  minRepDurationMs: number; repDebounceMs: number; trackingLostGraceMs: number;
}
export const DEFAULT_JUMPING_JACK_OPTIONS: Readonly<JumpingJackOptions> = {
  minLandmarkConfidence: 0.55, armOpenAngle: 145, armCloseAngle: 110, legOpenAngle: 145, legCloseAngle: 160,
  minRepDurationMs: 400, repDebounceMs: 600, trackingLostGraceMs: 1200,
};
export interface JumpingJackAnalysis {
  state: JumpingJackState; reps: number; armElevationAngle: number | null; legSeparationAngle: number | null;
  confidence: number | null; tracking: TrackingState; feedback: JumpingJackFeedback;
}
type JackPoint = Point2D;
type RequiredSide = { leftShoulder: JackPoint; rightShoulder: JackPoint; leftHip: JackPoint; rightHip: JackPoint; leftWrist: JackPoint; rightWrist: JackPoint; leftAnkle: JackPoint; rightAnkle: JackPoint; confidence: number };

function selectLandmarks(landmarks: readonly (JackPoint | undefined)[] | undefined, min: number): RequiredSide | null {
  if (!landmarks) return null;
  const leftShoulder = landmarks[11], rightShoulder = landmarks[12], leftWrist = landmarks[15], rightWrist = landmarks[16];
  const leftHip = landmarks[23], rightHip = landmarks[24], leftAnkle = landmarks[27], rightAnkle = landmarks[28];
  const points = [leftShoulder, rightShoulder, leftWrist, rightWrist, leftHip, rightHip, leftAnkle, rightAnkle];
  if (points.some((point) => !point || landmarkConfidence(point) < min)) return null;
  return { leftShoulder: leftShoulder!, rightShoulder: rightShoulder!, leftWrist: leftWrist!, rightWrist: rightWrist!, leftHip: leftHip!, rightHip: rightHip!, leftAnkle: leftAnkle!, rightAnkle: rightAnkle!, confidence: Math.min(...points.map(landmarkConfidence)) };
}

/** A repetition is one full closed→open→closed jumping-jack cycle. */
export class JumpingJackAnalyzer implements ExerciseAnalyzer<JumpingJackAnalysis> {
  private readonly options: JumpingJackOptions;
  private state: JumpingJackState = "CLOSED";
  private reps = 0;
  private closedEstablished = false;
  private startedAt: number | null = null;
  private lastRepAt: number | null = null;
  private lastTrackedAt: number | null = null;
  constructor(options: Partial<JumpingJackOptions> = {}) { this.options = { ...DEFAULT_JUMPING_JACK_OPTIONS, ...options }; }

  processFrame(landmarks: readonly (JackPoint | undefined)[] | undefined, timestampMs: number, aspectRatio = 1): JumpingJackAnalysis {
    const selected = Number.isFinite(timestampMs) ? selectLandmarks(landmarks, this.options.minLandmarkConfidence) : null;
    if (!selected) return this.missing(timestampMs);
    const leftArm = calculateAngle(selected.leftHip, selected.leftShoulder, selected.leftWrist, { minConfidence: this.options.minLandmarkConfidence, aspectRatio });
    const rightArm = calculateAngle(selected.rightHip, selected.rightShoulder, selected.rightWrist, { minConfidence: this.options.minLandmarkConfidence, aspectRatio });
    const leftLeg = calculateAngle(selected.leftShoulder, selected.leftHip, selected.leftAnkle, { minConfidence: this.options.minLandmarkConfidence, aspectRatio });
    const rightLeg = calculateAngle(selected.rightShoulder, selected.rightHip, selected.rightAnkle, { minConfidence: this.options.minLandmarkConfidence, aspectRatio });
    if ([leftArm, rightArm, leftLeg, rightLeg].some((angle) => angle === null)) return this.missing(timestampMs);
    const armElevationAngle = (leftArm! + rightArm!) / 2;
    const legSeparationAngle = (leftLeg! + rightLeg!) / 2;
    const isOpen = armElevationAngle >= this.options.armOpenAngle && legSeparationAngle <= this.options.legOpenAngle;
    const isClosed = armElevationAngle <= this.options.armCloseAngle && legSeparationAngle >= this.options.legCloseAngle;
    this.lastTrackedAt = timestampMs;
    let completed = false, partial = false;
    switch (this.state) {
      case "CLOSED":
        if (isClosed) this.closedEstablished = true;
        if (this.closedEstablished && (armElevationAngle >= this.options.armCloseAngle || legSeparationAngle <= this.options.legCloseAngle) && (this.lastRepAt === null || timestampMs - this.lastRepAt >= this.options.repDebounceMs)) { this.state = "OPENING"; this.startedAt = timestampMs; }
        break;
      case "OPENING":
        if (isOpen) this.state = "OPEN";
        else if (isClosed) { partial = true; this.finish(); }
        break;
      case "OPEN":
        if (armElevationAngle <= this.options.armCloseAngle || legSeparationAngle >= this.options.legCloseAngle) this.state = "CLOSING";
        break;
      case "CLOSING":
        if (isOpen) this.state = "OPEN";
        else if (isClosed) {
          const duration = this.startedAt === null ? 0 : timestampMs - this.startedAt;
          if (duration >= this.options.minRepDurationMs) { this.reps += 1; this.lastRepAt = timestampMs; completed = true; }
          this.finish(); this.closedEstablished = true;
        }
        break;
    }
    const feedback: JumpingJackFeedback = completed ? "Rep complete"
      : partial ? "Incomplete jumping jack"
        : this.state === "OPENING" && armElevationAngle < this.options.armOpenAngle ? "Raise arms higher"
          : this.state === "OPENING" && legSeparationAngle > this.options.legOpenAngle ? "Separate feet further"
            : this.state === "OPEN" || this.state === "CLOSING" ? "Return arms and feet together" : "Ready to begin";
    return { state: this.state, reps: this.reps, armElevationAngle, legSeparationAngle, confidence: selected.confidence, tracking: "tracked", feedback };
  }
  resetTracking(): JumpingJackAnalysis { this.state = "CLOSED"; this.startedAt = null; this.closedEstablished = false; return this.missing(this.lastTrackedAt ?? 0); }
  resetSession(): JumpingJackAnalysis { this.state = "CLOSED"; this.reps = 0; this.closedEstablished = false; this.startedAt = null; this.lastRepAt = null; this.lastTrackedAt = null; return this.empty("Front view unavailable"); }
  private finish(): void { this.state = "CLOSED"; this.startedAt = null; }
  private missing(timestampMs: number): JumpingJackAnalysis {
    const tracking: TrackingState = this.lastTrackedAt !== null && timestampMs - this.lastTrackedAt <= this.options.trackingLostGraceMs ? "tracking_lost" : "out_of_view";
    this.state = "CLOSED"; this.startedAt = null; this.closedEstablished = false;
    return { state: this.state, reps: this.reps, armElevationAngle: null, legSeparationAngle: null, confidence: null, tracking, feedback: tracking === "tracking_lost" ? "Tracking temporarily lost" : "Front view unavailable" };
  }
  private empty(feedback: JumpingJackFeedback): JumpingJackAnalysis { return { state: this.state, reps: this.reps, armElevationAngle: null, legSeparationAngle: null, confidence: null, tracking: "out_of_view", feedback }; }
}
