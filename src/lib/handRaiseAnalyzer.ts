import { landmarkConfidence, type Point2D } from "./angleCalculator.ts";

export type HandSide = "left" | "right";
export type HandRaiseState = "LOWERED" | "RAISED" | "TRACKING_LOST";
export type HandTrackingState = "tracked" | "tracking_lost" | "out_of_view";
export type HandRaiseFeedback =
  | "Raise either hand to begin"
  | "Hand raise detected — lower to complete"
  | "Hand raise complete"
  | "Move fully into camera view"
  | "Tracking temporarily lost";

export interface HandLandmark extends Point2D {}
export interface HandRaiseAnalysis {
  state: HandRaiseState;
  reps: number;
  leftRaised: boolean | null;
  rightRaised: boolean | null;
  confidence: number | null;
  tracking: HandTrackingState;
  feedback: HandRaiseFeedback;
}

const HAND_LANDMARKS = {
  left: { shoulder: 11, wrist: 15 },
  right: { shoulder: 12, wrist: 16 },
} as const;

const DEFAULT_MIN_CONFIDENCE = 0.5;
const DEFAULT_SHOULDER_MARGIN = 0.025;

function raisedForSide(
  shoulder: HandLandmark,
  wrist: HandLandmark,
  wasRaised: boolean | null,
  margin: number,
): boolean {
  const threshold = wasRaised ? shoulder.y + margin : shoulder.y - margin;
  return wrist.y < threshold;
}

export class HandRaiseAnalyzer {
  private reps = 0;
  private minConfidence: number;
  private shoulderMargin: number;
  private leftRaised: boolean | null = null;
  private rightRaised: boolean | null = null;
  private isArmed = false;
  private cycleActive = false;

  constructor(options: { minConfidence?: number; shoulderMargin?: number } = {}) {
    this.minConfidence = options.minConfidence ?? DEFAULT_MIN_CONFIDENCE;
    this.shoulderMargin = options.shoulderMargin ?? DEFAULT_SHOULDER_MARGIN;
  }

  processFrame(landmarks: readonly (HandLandmark | undefined)[] | undefined): HandRaiseAnalysis {
    const sides = ["left", "right"] as const;
    const points = sides.map((side) => {
      const indices = HAND_LANDMARKS[side];
      const shoulder = landmarks?.[indices.shoulder];
      const wrist = landmarks?.[indices.wrist];
      const confidence = Math.min(landmarkConfidence(shoulder), landmarkConfidence(wrist));
      return { side, shoulder, wrist, confidence };
    });
    const missingSide = points.some(({ shoulder, wrist, confidence }) => !shoulder || !wrist || confidence < this.minConfidence);
    if (missingSide) return this.lostTracking(points.some(({ confidence }) => confidence >= this.minConfidence));

    const left = points[0]!;
    const right = points[1]!;
    const leftRaised = raisedForSide(left.shoulder!, left.wrist!, this.leftRaised, this.shoulderMargin);
    const rightRaised = raisedForSide(right.shoulder!, right.wrist!, this.rightRaised, this.shoulderMargin);
    this.leftRaised = leftRaised;
    this.rightRaised = rightRaised;

    const anyRaised = leftRaised || rightRaised;
    let justCompleted = false;
    if (!this.isArmed) {
      if (!anyRaised) this.isArmed = true;
    } else if (anyRaised) {
      this.cycleActive = true;
    } else if (this.cycleActive) {
      this.reps += 1;
      this.cycleActive = false;
      justCompleted = true;
    }

    const confidence = Math.min(left.confidence, right.confidence);
    return {
      state: anyRaised ? "RAISED" : "LOWERED",
      reps: this.reps,
      leftRaised,
      rightRaised,
      confidence,
      tracking: "tracked",
      feedback: justCompleted ? "Hand raise complete" : anyRaised ? "Hand raise detected — lower to complete" : "Raise either hand to begin",
    };
  }

  resetSession(): HandRaiseAnalysis {
    this.reps = 0;
    this.leftRaised = null;
    this.rightRaised = null;
    this.isArmed = false;
    this.cycleActive = false;
    return this.emptyResult("Move fully into camera view", "out_of_view");
  }

  suspendTracking(): HandRaiseAnalysis {
    this.leftRaised = null;
    this.rightRaised = null;
    this.isArmed = false;
    this.cycleActive = false;
    return this.emptyResult("Tracking temporarily lost", "tracking_lost");
  }

  private lostTracking(anySideVisible: boolean): HandRaiseAnalysis {
    this.leftRaised = null;
    this.rightRaised = null;
    this.isArmed = false;
    this.cycleActive = false;
    return this.emptyResult(
      anySideVisible ? "Tracking temporarily lost" : "Move fully into camera view",
      anySideVisible ? "tracking_lost" : "out_of_view",
    );
  }

  private emptyResult(feedback: HandRaiseFeedback, tracking: HandTrackingState): HandRaiseAnalysis {
    return {
      state: "TRACKING_LOST",
      reps: this.reps,
      leftRaised: null,
      rightRaised: null,
      confidence: null,
      tracking,
      feedback,
    };
  }
}
