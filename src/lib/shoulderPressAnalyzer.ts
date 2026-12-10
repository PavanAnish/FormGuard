import { calculateAngle, landmarkConfidence, type Point2D } from "./angleCalculator.ts";
import type { ExerciseAnalyzer } from "./exerciseAnalyzer.ts";
import type { TrackingState } from "./squatAnalyzer.ts";

export type ShoulderPressState = "START_POSITION" | "PRESSING" | "TOP_POSITION" | "LOWERING";
export type ShoulderPressFeedback = "Ready at shoulder level" | "Extend your arms fully." | "Keep both arms balanced." | "Lower your arms in a controlled movement." | "Keep your torso stable." | "Incomplete shoulder press." | "Tracking temporarily lost" | "Unable to assess" | "Rep complete";
export interface ShoulderPressOptions {
  minLandmarkConfidence: number; startElbowAngleMax: number; topElbowAngleMin: number; topWristAboveShoulderRatio: number;
  startWristShoulderTolerance: number; returnWristShoulderTolerance: number; minRepDurationMs: number; repDebounceMs: number;
  trackingLostGraceMs: number; asymmetryToleranceDegrees: number; maxTorsoLeanDegrees: number; minShoulderWidthTorsoRatio: number; smoothingAlpha: number;
}
export const DEFAULT_SHOULDER_PRESS_OPTIONS: Readonly<ShoulderPressOptions> = {
  minLandmarkConfidence: 0.55, startElbowAngleMax: 125, topElbowAngleMin: 155, topWristAboveShoulderRatio: 0.12,
  startWristShoulderTolerance: 0.32, returnWristShoulderTolerance: 0.38, minRepDurationMs: 500, repDebounceMs: 650,
  trackingLostGraceMs: 1200, asymmetryToleranceDegrees: 24, maxTorsoLeanDegrees: 20, minShoulderWidthTorsoRatio: 0.3, smoothingAlpha: 0.45,
};
export interface ShoulderPressAnalysis {
  state: ShoulderPressState; reps: number; leftElbowAngle: number | null; rightElbowAngle: number | null;
  symmetryDifference: number | null; torsoLean: number | null; confidence: number | null; tracking: TrackingState; feedback: ShoulderPressFeedback;
}
type Points = { leftShoulder: Point2D; rightShoulder: Point2D; leftElbow: Point2D; rightElbow: Point2D; leftWrist: Point2D; rightWrist: Point2D; leftHip: Point2D; rightHip: Point2D; confidence: number };

function selectPoints(landmarks: readonly (Point2D | undefined)[] | undefined, min: number): Points | null {
  if (!landmarks) return null;
  const [leftShoulder,rightShoulder,leftElbow,rightElbow,leftWrist,rightWrist,leftHip,rightHip] = [11,12,13,14,15,16,23,24].map(i => landmarks[i]);
  const points = [leftShoulder,rightShoulder,leftElbow,rightElbow,leftWrist,rightWrist,leftHip,rightHip];
  if (points.some(p => !p || landmarkConfidence(p) < min)) return null;
  return { leftShoulder:leftShoulder!, rightShoulder:rightShoulder!, leftElbow:leftElbow!, rightElbow:rightElbow!, leftWrist:leftWrist!, rightWrist:rightWrist!, leftHip:leftHip!, rightHip:rightHip!, confidence:Math.min(...points.map(landmarkConfidence)) };
}

/** Bilateral front-view press counter. A rep completes only when both arms return to shoulder level. */
export class ShoulderPressAnalyzer implements ExerciseAnalyzer<ShoulderPressAnalysis> {
  private readonly options: ShoulderPressOptions;
  private state: ShoulderPressState = "START_POSITION"; private reps = 0; private startAt: number | null = null; private lastRepAt: number | null = null; private lastTrackedAt: number | null = null;
  private leftSmooth: number | null = null; private rightSmooth: number | null = null; private topReached = false;
  constructor(options: Partial<ShoulderPressOptions> = {}) { this.options = { ...DEFAULT_SHOULDER_PRESS_OPTIONS, ...options }; }

  processFrame(landmarks: readonly (Point2D | undefined)[] | undefined, timestampMs: number, aspectRatio = 1): ShoulderPressAnalysis {
    const p = Number.isFinite(timestampMs) ? selectPoints(landmarks, this.options.minLandmarkConfidence) : null;
    if (!p) return this.missing(timestampMs);
    const left = calculateAngle(p.leftShoulder,p.leftElbow,p.leftWrist,{minConfidence:this.options.minLandmarkConfidence,aspectRatio});
    const right = calculateAngle(p.rightShoulder,p.rightElbow,p.rightWrist,{minConfidence:this.options.minLandmarkConfidence,aspectRatio});
    const torso = this.torsoMetrics(p,aspectRatio);
    if (left === null || right === null || !torso || !this.frontView(p,aspectRatio)) return this.unavailable();
    const alpha = this.options.smoothingAlpha;
    this.leftSmooth = this.leftSmooth === null ? left : this.leftSmooth + alpha * (left-this.leftSmooth);
    this.rightSmooth = this.rightSmooth === null ? right : this.rightSmooth + alpha * (right-this.rightSmooth);
    const l=this.leftSmooth, r=this.rightSmooth, symmetry=Math.abs(l-r), lean=torso.lean;
    const scale = torso.length;
    const wristsAtShoulders = Math.abs(p.leftWrist.y-p.leftShoulder.y) <= scale*this.options.startWristShoulderTolerance && Math.abs(p.rightWrist.y-p.rightShoulder.y) <= scale*this.options.startWristShoulderTolerance;
    const wristsAbove = p.leftWrist.y <= p.leftShoulder.y-scale*this.options.topWristAboveShoulderRatio && p.rightWrist.y <= p.rightShoulder.y-scale*this.options.topWristAboveShoulderRatio;
    const start = l <= this.options.startElbowAngleMax && r <= this.options.startElbowAngleMax && wristsAtShoulders;
    const top = l >= this.options.topElbowAngleMin && r >= this.options.topElbowAngleMin && wristsAbove;
    this.lastTrackedAt=timestampMs; let completed=false, incomplete=false;
    switch(this.state) {
      case "START_POSITION": if(start && this.canMove(timestampMs)){this.state="PRESSING";this.startAt=timestampMs;this.topReached=false;} break;
      case "PRESSING": if(top){this.state="TOP_POSITION";this.topReached=true;} else if(start){incomplete=true;this.finish();} break;
      case "TOP_POSITION": if(l<=this.options.startElbowAngleMax+10 || r<=this.options.startElbowAngleMax+10){this.state="LOWERING";} break;
      case "LOWERING": if(top){this.state="TOP_POSITION";} else if(start){const duration=this.startAt===null?0:timestampMs-this.startAt;if(this.topReached && duration>=this.options.minRepDurationMs && this.canMove(timestampMs)){this.reps++;this.lastRepAt=timestampMs;completed=true;}else incomplete=true;this.finish();} break;
    }
    const feedback: ShoulderPressFeedback = completed?"Rep complete":incomplete?"Incomplete shoulder press.":lean>this.options.maxTorsoLeanDegrees?"Keep your torso stable.":symmetry>this.options.asymmetryToleranceDegrees && (this.state!=="START_POSITION")?"Keep both arms balanced.":this.state==="PRESSING"?"Extend your arms fully.":this.state==="TOP_POSITION"||this.state==="LOWERING"?"Lower your arms in a controlled movement.":"Ready at shoulder level";
    return {state:this.state,reps:this.reps,leftElbowAngle:l,rightElbowAngle:r,symmetryDifference:symmetry,torsoLean:lean,confidence:p.confidence,tracking:"tracked",feedback};
  }
  resetTracking(): ShoulderPressAnalysis { this.clearPartial();this.leftSmooth=null;this.rightSmooth=null;return this.missing(this.lastTrackedAt??0); }
  resetSession(): ShoulderPressAnalysis { this.state="START_POSITION";this.reps=0;this.startAt=null;this.lastRepAt=null;this.lastTrackedAt=null;this.leftSmooth=null;this.rightSmooth=null;this.topReached=false;return this.empty("Unable to assess"); }
  private canMove(t:number){return this.lastRepAt===null||t-this.lastRepAt>=this.options.repDebounceMs;}
  private finish(){this.clearPartial();}
  private clearPartial(){this.state="START_POSITION";this.startAt=null;this.topReached=false;}
  private torsoMetrics(p:Points,ar:number){const sx=(p.leftShoulder.x+p.rightShoulder.x)/2, sy=(p.leftShoulder.y+p.rightShoulder.y)/2,hx=(p.leftHip.x+p.rightHip.x)/2,hy=(p.leftHip.y+p.rightHip.y)/2,dx=(sx-hx)*ar,dy=sy-hy,len=Math.hypot(dx,dy);return len<.02?null:{length:len,lean:Math.abs(Math.atan2(dx,-dy)*180/Math.PI)};}
  private frontView(p:Points,ar:number){const s=Math.abs(p.leftShoulder.x-p.rightShoulder.x)*ar,t=this.torsoMetrics(p,ar);return !!t&&s/t.length>=this.options.minShoulderWidthTorsoRatio;}
  private unavailable():ShoulderPressAnalysis{this.clearPartial();this.leftSmooth=null;this.rightSmooth=null;return {state:this.state,reps:this.reps,leftElbowAngle:null,rightElbowAngle:null,symmetryDifference:null,torsoLean:null,confidence:null,tracking:"out_of_view",feedback:"Unable to assess"};}
  private missing(t:number):ShoulderPressAnalysis{const tracking:TrackingState=this.lastTrackedAt!==null&&t-this.lastTrackedAt<=this.options.trackingLostGraceMs?"tracking_lost":"out_of_view";this.clearPartial();this.leftSmooth=null;this.rightSmooth=null;return {state:this.state,reps:this.reps,leftElbowAngle:null,rightElbowAngle:null,symmetryDifference:null,torsoLean:null,confidence:null,tracking,feedback:tracking==="tracking_lost"?"Tracking temporarily lost":"Unable to assess"};}
  private empty(feedback:ShoulderPressFeedback):ShoulderPressAnalysis{return {state:this.state,reps:this.reps,leftElbowAngle:null,rightElbowAngle:null,symmetryDifference:null,torsoLean:null,confidence:null,tracking:"out_of_view",feedback};}
}
