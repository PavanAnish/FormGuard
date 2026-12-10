import { calculateAngle, landmarkConfidence, type Point2D } from "./angleCalculator.ts";
import type { ExerciseAnalyzer } from "./exerciseAnalyzer.ts";
import type { TrackingState } from "./squatAnalyzer.ts";

export type HighKneesState = "READY" | "LEFT_LIFTED" | "RIGHT_LIFTED";
export type HighKneesFeedback = "Ready to begin" | "Lift your knees higher." | "Maintain an alternating rhythm." | "Keep your hips steady." | "Incomplete knee lift." | "Tracking temporarily lost" | "Unable to assess" | "Rep complete";
export interface HighKneesOptions { minLandmarkConfidence:number; liftHeightRatio:number; returnHeightRatio:number; minRepDurationMs:number; repDebounceMs:number; trackingLostGraceMs:number; smoothingAlpha:number; maxHipSwayRatio:number; minHipWidthLegRatio:number; neutralFramesAfterLoss:number; }
export const DEFAULT_HIGH_KNEES_OPTIONS:Readonly<HighKneesOptions>={minLandmarkConfidence:.55,liftHeightRatio:.12,returnHeightRatio:-.12,minRepDurationMs:180,repDebounceMs:180,trackingLostGraceMs:1200,smoothingAlpha:.4,maxHipSwayRatio:.22,minHipWidthLegRatio:.18,neutralFramesAfterLoss:2};
export interface HighKneesAnalysis { state:HighKneesState; reps:number; leftReps:number; rightReps:number; leftKneeHeightRatio:number|null; rightKneeHeightRatio:number|null; leftKneeAngle:number|null; rightKneeAngle:number|null; tracking:TrackingState; feedback:HighKneesFeedback; }
type HighKneesPoints={leftHip:Point2D;rightHip:Point2D;leftKnee:Point2D;rightKnee:Point2D;leftAnkle:Point2D;rightAnkle:Point2D;confidence:number};
function selectPoints(ls:readonly (Point2D|undefined)[]|undefined,min:number):HighKneesPoints|null{if(!ls)return null;const [lh,rh,lk,rk,la,ra]=[23,24,25,26,27,28].map(i=>ls[i]);const ps=[lh,rh,lk,rk,la,ra];if(ps.some(p=>!p||landmarkConfidence(p)<min))return null;return {leftHip:lh!,rightHip:rh!,leftKnee:lk!,rightKnee:rk!,leftAnkle:la!,rightAnkle:ra!,confidence:Math.min(...ps.map(landmarkConfidence))};}

/** Counts each alternating knee lift only after that knee returns below its hip. */
export class HighKneesAnalyzer implements ExerciseAnalyzer<HighKneesAnalysis>{
 private readonly options:HighKneesOptions;private state:HighKneesState="READY";private reps=0;private leftReps=0;private rightReps=0;private expected:"left"|"right"|null=null;private startedAt:number|null=null;private lastRepAt:number|null=null;private lastTrackedAt:number|null=null;private leftSmooth:number|null=null;private rightSmooth:number|null=null;private hipCenterX:number|null=null;private awaitNeutral=false;private neutralFramesSeen=0;
 constructor(options:Partial<HighKneesOptions>={}){this.options={...DEFAULT_HIGH_KNEES_OPTIONS,...options};}
 processFrame(landmarks:readonly (Point2D|undefined)[]|undefined,timestampMs:number,aspectRatio=1):HighKneesAnalysis{
  const p=Number.isFinite(timestampMs)?selectPoints(landmarks,this.options.minLandmarkConfidence):null;if(!p)return this.missing(timestampMs);
  const leftLength=Math.hypot((p.leftAnkle.x-p.leftHip.x)*aspectRatio,p.leftAnkle.y-p.leftHip.y),rightLength=Math.hypot((p.rightAnkle.x-p.rightHip.x)*aspectRatio,p.rightAnkle.y-p.rightHip.y);if(leftLength<.08||rightLength<.08||Math.abs(p.leftHip.x-p.rightHip.x)*aspectRatio/((leftLength+rightLength)/2)<this.options.minHipWidthLegRatio)return this.unavailable();
  const leftRaw=(p.leftHip.y-p.leftKnee.y)/leftLength,rightRaw=(p.rightHip.y-p.rightKnee.y)/rightLength,a=this.options.smoothingAlpha;
  const leftAngle=calculateAngle(p.leftHip,p.leftKnee,p.leftAnkle,{minConfidence:this.options.minLandmarkConfidence,aspectRatio}),rightAngle=calculateAngle(p.rightHip,p.rightKnee,p.rightAnkle,{minConfidence:this.options.minLandmarkConfidence,aspectRatio});
  if(leftAngle===null||rightAngle===null)return this.unavailable();
  this.leftSmooth=this.leftSmooth===null?leftRaw:this.leftSmooth+a*(leftRaw-this.leftSmooth);this.rightSmooth=this.rightSmooth===null?rightRaw:this.rightSmooth+a*(rightRaw-this.rightSmooth);
  const left=this.leftSmooth,right=this.rightSmooth,hipX=(p.leftHip.x+p.rightHip.x)/2;const hipSway=this.hipCenterX===null?0:Math.abs(hipX-this.hipCenterX)*aspectRatio/((leftLength+rightLength)/2);this.hipCenterX=this.hipCenterX===null?hipX:this.hipCenterX*.88+hipX*.12;
  if(this.awaitNeutral){this.neutralFramesSeen=left<=this.options.returnHeightRatio&&right<=this.options.returnHeightRatio?this.neutralFramesSeen+1:0;if(this.neutralFramesSeen<this.options.neutralFramesAfterLoss){this.lastTrackedAt=timestampMs;return {state:"READY",reps:this.reps,leftReps:this.leftReps,rightReps:this.rightReps,leftKneeHeightRatio:left,rightKneeHeightRatio:right,leftKneeAngle:leftAngle,rightKneeAngle:rightAngle,tracking:"tracking_lost",feedback:"Tracking temporarily lost"};}this.awaitNeutral=false;this.expected=null;}
  this.lastTrackedAt=timestampMs;let completed=false,incomplete=false,wrongSide=false;
  if(this.state==="READY"){
   const chosen=this.expected??(left>=right?"left":"right"),value=chosen==="left"?left:right,other=chosen==="left"?right:left;
   if(value>=this.options.liftHeightRatio){this.state=chosen==="left"?"LEFT_LIFTED":"RIGHT_LIFTED";this.startedAt=timestampMs;}
   else if(this.expected!==null&&other>=this.options.liftHeightRatio)wrongSide=true;
  }else{
   const side=this.state==="LEFT_LIFTED"?"left":"right",height=side==="left"?left:right,opposite=side==="left"?right:left;
   if(opposite>=this.options.liftHeightRatio && opposite>height+.04)wrongSide=true;
   if(height<=this.options.returnHeightRatio){const duration=this.startedAt===null?0:timestampMs-this.startedAt;if(duration>=this.options.minRepDurationMs&&this.canComplete(timestampMs)){this.reps++;if(side==="left")this.leftReps++;else this.rightReps++;this.expected=side==="left"?"right":"left";this.lastRepAt=timestampMs;completed=true;}else incomplete=true;this.state="READY";this.startedAt=null;}
  }
  const feedback:HighKneesFeedback=completed?"Rep complete":wrongSide?"Maintain an alternating rhythm.":incomplete?"Incomplete knee lift.":hipSway>this.options.maxHipSwayRatio?"Keep your hips steady.":this.state!=="READY"?"Maintain an alternating rhythm.":Math.max(left,right)>this.options.returnHeightRatio+.04&&Math.max(left,right)<this.options.liftHeightRatio?"Lift your knees higher.":"Ready to begin";
  return {state:this.state,reps:this.reps,leftReps:this.leftReps,rightReps:this.rightReps,leftKneeHeightRatio:left,rightKneeHeightRatio:right,leftKneeAngle:leftAngle,rightKneeAngle:rightAngle,tracking:"tracked",feedback};
 }
 resetTracking():HighKneesAnalysis{this.clearPartial();this.leftSmooth=null;this.rightSmooth=null;this.hipCenterX=null;return this.missing(this.lastTrackedAt??0);}
 resetSession():HighKneesAnalysis{this.state="READY";this.reps=0;this.leftReps=0;this.rightReps=0;this.expected=null;this.startedAt=null;this.lastRepAt=null;this.lastTrackedAt=null;this.leftSmooth=null;this.rightSmooth=null;this.hipCenterX=null;this.awaitNeutral=false;this.neutralFramesSeen=0;return this.empty("Unable to assess");}
 private canComplete(t:number){return this.lastRepAt===null||t-this.lastRepAt>=this.options.repDebounceMs;}
 private clearPartial(){this.state="READY";this.startedAt=null;}
 private unavailable():HighKneesAnalysis{this.clearPartial();this.leftSmooth=null;this.rightSmooth=null;this.hipCenterX=null;this.awaitNeutral=true;this.neutralFramesSeen=0;return {...this.base(),tracking:"out_of_view",feedback:"Unable to assess",leftKneeHeightRatio:null,rightKneeHeightRatio:null,leftKneeAngle:null,rightKneeAngle:null};}
 private missing(t:number):HighKneesAnalysis{const tracking:TrackingState=this.lastTrackedAt!==null&&t-this.lastTrackedAt<=this.options.trackingLostGraceMs?"tracking_lost":"out_of_view";this.clearPartial();this.leftSmooth=null;this.rightSmooth=null;this.hipCenterX=null;this.awaitNeutral=true;this.neutralFramesSeen=0;return {...this.base(),tracking,feedback:tracking==="tracking_lost"?"Tracking temporarily lost":"Unable to assess",leftKneeHeightRatio:null,rightKneeHeightRatio:null,leftKneeAngle:null,rightKneeAngle:null};}
 private base(){return {state:this.state,reps:this.reps,leftReps:this.leftReps,rightReps:this.rightReps};}
 private empty(feedback:HighKneesFeedback):HighKneesAnalysis{return {...this.base(),leftKneeHeightRatio:null,rightKneeHeightRatio:null,leftKneeAngle:null,rightKneeAngle:null,tracking:"out_of_view",feedback};}
}
