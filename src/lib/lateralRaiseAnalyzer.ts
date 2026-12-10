import { calculateAngle, landmarkConfidence, type Point2D } from "./angleCalculator.ts";
import type { ExerciseAnalyzer } from "./exerciseAnalyzer.ts";
import type { TrackingState } from "./squatAnalyzer.ts";

export type LateralRaiseState = "ARMS_DOWN" | "RAISING" | "TOP_POSITION" | "LOWERING";
export type LateralRaiseFeedback = "Ready with arms down" | "Raise your arms a little higher." | "Keep both arms symmetrical." | "Control the lowering movement." | "Incomplete lateral raise." | "Stand upright." | "Tracking temporarily lost" | "Unable to assess" | "Rep complete";
export interface LateralRaiseOptions {
  minLandmarkConfidence: number;
  raiseStartAngle: number;
  topAngle: number;
  armsDownAngle: number;
  minRepDurationMs: number;
  repDebounceMs: number;
  trackingLostGraceMs: number;
  symmetryToleranceDegrees: number;
  maxTorsoLeanDegrees: number;
  minShoulderWidthTorsoRatio: number;
  smoothingAlpha: number;
}
export const DEFAULT_LATERAL_RAISE_OPTIONS: Readonly<LateralRaiseOptions> = {
  minLandmarkConfidence: 0.55, raiseStartAngle: 45, topAngle: 70, armsDownAngle: 30,
  minRepDurationMs: 500, repDebounceMs: 600, trackingLostGraceMs: 1200,
  symmetryToleranceDegrees: 24, maxTorsoLeanDegrees: 20, minShoulderWidthTorsoRatio: 0.3,
  smoothingAlpha: 0.45,
};
export interface LateralRaiseAnalysis {
  state: LateralRaiseState;
  reps: number;
  leftShoulderElevation: number | null;
  rightShoulderElevation: number | null;
  symmetryDifference: number | null;
  torsoLean: number | null;
  confidence: number | null;
  tracking: TrackingState;
  feedback: LateralRaiseFeedback;
}

type RaisePoint = Point2D;
type RequiredPoints = {
  leftShoulder: RaisePoint; rightShoulder: RaisePoint; leftElbow: RaisePoint; rightElbow: RaisePoint;
  leftWrist: RaisePoint; rightWrist: RaisePoint; leftHip: RaisePoint; rightHip: RaisePoint; confidence: number;
};

function selectRequiredPoints(landmarks: readonly (RaisePoint | undefined)[] | undefined, minimumConfidence: number): RequiredPoints | null {
  if (!landmarks) return null;
  const leftShoulder = landmarks[11], rightShoulder = landmarks[12];
  const leftElbow = landmarks[13], rightElbow = landmarks[14];
  const leftWrist = landmarks[15], rightWrist = landmarks[16];
  const leftHip = landmarks[23], rightHip = landmarks[24];
  const points = [leftShoulder, rightShoulder, leftElbow, rightElbow, leftWrist, rightWrist, leftHip, rightHip];
  if (points.some((point) => !point || landmarkConfidence(point) < minimumConfidence)) return null;
  return {
    leftShoulder: leftShoulder!, rightShoulder: rightShoulder!, leftElbow: leftElbow!, rightElbow: rightElbow!,
    leftWrist: leftWrist!, rightWrist: rightWrist!, leftHip: leftHip!, rightHip: rightHip!,
    confidence: Math.min(...points.map(landmarkConfidence)),
  };
}

/** Front-view bilateral counter. A rep requires raising both arms and lowering both arms. */
export class LateralRaiseAnalyzer implements ExerciseAnalyzer<LateralRaiseAnalysis> {
  private readonly options: LateralRaiseOptions;
  private state: LateralRaiseState = "ARMS_DOWN";
  private reps = 0;
  private armsDownEstablished = false;
  private startedAt: number | null = null;
  private lastRepAt: number | null = null;
  private lastTrackedAt: number | null = null;
  private leftSmoothed: number | null = null;
  private rightSmoothed: number | null = null;
  private leftPeak: number | null = null;
  private rightPeak: number | null = null;

  constructor(options: Partial<LateralRaiseOptions> = {}) { this.options = { ...DEFAULT_LATERAL_RAISE_OPTIONS, ...options }; }

  processFrame(landmarks: readonly (RaisePoint | undefined)[] | undefined, timestampMs: number, aspectRatio = 1): LateralRaiseAnalysis {
    const points = Number.isFinite(timestampMs) ? selectRequiredPoints(landmarks, this.options.minLandmarkConfidence) : null;
    if (!points) return this.missing(timestampMs);
    const leftRaw = calculateAngle(points.leftHip, points.leftShoulder, points.leftElbow, { minConfidence: this.options.minLandmarkConfidence, aspectRatio });
    const rightRaw = calculateAngle(points.rightHip, points.rightShoulder, points.rightElbow, { minConfidence: this.options.minLandmarkConfidence, aspectRatio });
    if (leftRaw === null || rightRaw === null || !this.hasFrontView(points, aspectRatio)) return this.unavailable();
    const torsoLean = this.measureTorsoLean(points, aspectRatio);
    if (torsoLean === null) return this.unavailable();
    const alpha = this.options.smoothingAlpha;
    const leftShoulderElevation = this.leftSmoothed === null ? leftRaw : this.leftSmoothed + alpha * (leftRaw - this.leftSmoothed);
    const rightShoulderElevation = this.rightSmoothed === null ? rightRaw : this.rightSmoothed + alpha * (rightRaw - this.rightSmoothed);
    this.leftSmoothed = leftShoulderElevation;
    this.rightSmoothed = rightShoulderElevation;
    const symmetryDifference = Math.abs(leftShoulderElevation - rightShoulderElevation);
    const bothDown = leftShoulderElevation <= this.options.armsDownAngle && rightShoulderElevation <= this.options.armsDownAngle;
    const bothTop = leftShoulderElevation >= this.options.topAngle && rightShoulderElevation >= this.options.topAngle;
    this.lastTrackedAt = timestampMs;
    let completed = false;
    let incomplete = false;

    switch (this.state) {
      case "ARMS_DOWN":
        if (bothDown) this.armsDownEstablished = true;
        if (this.armsDownEstablished && Math.max(leftShoulderElevation, rightShoulderElevation) >= this.options.raiseStartAngle && this.canStart(timestampMs)) {
          this.state = "RAISING";
          this.startedAt = timestampMs;
          this.leftPeak = leftShoulderElevation;
          this.rightPeak = rightShoulderElevation;
        }
        break;
      case "RAISING":
        this.recordPeaks(leftShoulderElevation, rightShoulderElevation);
        if (bothTop) this.state = "TOP_POSITION";
        else if (bothDown) { incomplete = true; this.finishMovement(); }
        break;
      case "TOP_POSITION":
        this.recordPeaks(leftShoulderElevation, rightShoulderElevation);
        if (leftShoulderElevation <= this.options.armsDownAngle || rightShoulderElevation <= this.options.armsDownAngle) this.state = "LOWERING";
        break;
      case "LOWERING":
        this.recordPeaks(leftShoulderElevation, rightShoulderElevation);
        if (bothTop) this.state = "TOP_POSITION";
        else if (bothDown) {
          const duration = this.startedAt === null ? 0 : timestampMs - this.startedAt;
          if (duration >= this.options.minRepDurationMs && this.canComplete(timestampMs)) {
            this.reps += 1;
            this.lastRepAt = timestampMs;
            completed = true;
          }
          this.finishMovement();
          this.armsDownEstablished = true;
        }
        break;
    }

    const feedback: LateralRaiseFeedback = completed ? "Rep complete"
      : incomplete ? "Incomplete lateral raise."
        : torsoLean > this.options.maxTorsoLeanDegrees ? "Stand upright."
          : symmetryDifference >= this.options.symmetryToleranceDegrees && Math.max(leftShoulderElevation, rightShoulderElevation) >= this.options.raiseStartAngle ? "Keep both arms symmetrical."
            : this.state === "RAISING" ? "Raise your arms a little higher."
              : this.state === "TOP_POSITION" || this.state === "LOWERING" ? "Control the lowering movement."
                : "Ready with arms down";
    return { state: this.state, reps: this.reps, leftShoulderElevation, rightShoulderElevation, symmetryDifference, torsoLean, confidence: points.confidence, tracking: "tracked", feedback };
  }

  resetTracking(): LateralRaiseAnalysis {
    this.clearPartialMovement();
    this.armsDownEstablished = false;
    this.leftSmoothed = null; this.rightSmoothed = null;
    return this.missing(this.lastTrackedAt ?? 0);
  }
  resetSession(): LateralRaiseAnalysis {
    this.state = "ARMS_DOWN"; this.reps = 0; this.armsDownEstablished = false;
    this.startedAt = null; this.lastRepAt = null; this.lastTrackedAt = null;
    this.leftSmoothed = null; this.rightSmoothed = null; this.leftPeak = null; this.rightPeak = null;
    return this.empty("Unable to assess");
  }

  private canStart(timestampMs: number): boolean { return this.lastRepAt === null || timestampMs - this.lastRepAt >= this.options.repDebounceMs; }
  private canComplete(timestampMs: number): boolean { return this.lastRepAt === null || timestampMs - this.lastRepAt >= this.options.repDebounceMs; }
  private recordPeaks(left: number, right: number): void {
    this.leftPeak = this.leftPeak === null ? left : Math.max(this.leftPeak, left);
    this.rightPeak = this.rightPeak === null ? right : Math.max(this.rightPeak, right);
  }
  private clearPartialMovement(): void { this.state = "ARMS_DOWN"; this.startedAt = null; this.leftPeak = null; this.rightPeak = null; }
  private finishMovement(): void { this.clearPartialMovement(); }
  private hasFrontView(points: RequiredPoints, aspectRatio: number): boolean {
    const shoulderCenterX = (points.leftShoulder.x + points.rightShoulder.x) / 2;
    const shoulderCenterY = (points.leftShoulder.y + points.rightShoulder.y) / 2;
    const hipCenterX = (points.leftHip.x + points.rightHip.x) / 2;
    const hipCenterY = (points.leftHip.y + points.rightHip.y) / 2;
    const shoulderWidth = Math.abs(points.leftShoulder.x - points.rightShoulder.x) * aspectRatio;
    const torsoLength = Math.hypot((shoulderCenterX - hipCenterX) * aspectRatio, shoulderCenterY - hipCenterY);
    return torsoLength > 0 && shoulderWidth / torsoLength >= this.options.minShoulderWidthTorsoRatio;
  }
  private measureTorsoLean(points: RequiredPoints, aspectRatio: number): number | null {
    const shoulderCenterX = (points.leftShoulder.x + points.rightShoulder.x) / 2;
    const shoulderCenterY = (points.leftShoulder.y + points.rightShoulder.y) / 2;
    const hipCenterX = (points.leftHip.x + points.rightHip.x) / 2;
    const hipCenterY = (points.leftHip.y + points.rightHip.y) / 2;
    const dx = (shoulderCenterX - hipCenterX) * aspectRatio;
    const dy = shoulderCenterY - hipCenterY;
    if (Math.hypot(dx, dy) < 0.02) return null;
    return Math.abs(Math.atan2(dx, -dy) * 180 / Math.PI);
  }
  private unavailable(): LateralRaiseAnalysis {
    this.clearPartialMovement(); this.armsDownEstablished = false; this.leftSmoothed = null; this.rightSmoothed = null;
    return { state: this.state, reps: this.reps, leftShoulderElevation: null, rightShoulderElevation: null, symmetryDifference: null, torsoLean: null, confidence: null, tracking: "out_of_view", feedback: "Unable to assess" };
  }
  private missing(timestampMs: number): LateralRaiseAnalysis {
    const tracking: TrackingState = this.lastTrackedAt !== null && timestampMs - this.lastTrackedAt <= this.options.trackingLostGraceMs ? "tracking_lost" : "out_of_view";
    this.clearPartialMovement(); this.armsDownEstablished = false; this.leftSmoothed = null; this.rightSmoothed = null;
    return { state: this.state, reps: this.reps, leftShoulderElevation: null, rightShoulderElevation: null, symmetryDifference: null, torsoLean: null, confidence: null, tracking, feedback: tracking === "tracking_lost" ? "Tracking temporarily lost" : "Unable to assess" };
  }
  private empty(feedback: LateralRaiseFeedback): LateralRaiseAnalysis {
    return { state: this.state, reps: this.reps, leftShoulderElevation: null, rightShoulderElevation: null, symmetryDifference: null, torsoLean: null, confidence: null, tracking: "out_of_view", feedback };
  }
}
