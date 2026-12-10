"use client";
import { useCallback, useRef, useState } from "react";
import type { NormalizedLandmark } from "@mediapipe/tasks-vision";
import { ShoulderPressAnalyzer, type ShoulderPressAnalysis } from "@/lib/shoulderPressAnalyzer";
const INITIAL:ShoulderPressAnalysis={state:"START_POSITION",reps:0,leftElbowAngle:null,rightElbowAngle:null,symmetryDifference:null,torsoLean:null,confidence:null,tracking:"out_of_view",feedback:"Unable to assess"};
export function useShoulderPressAnalysis(){const analyzer=useRef<ShoulderPressAnalyzer|null>(null);if(!analyzer.current)analyzer.current=new ShoulderPressAnalyzer();const [analysis,setAnalysis]=useState(INITIAL),current=useRef(analysis);current.current=analysis;
 const onPoseFrame=useCallback((landmarks:readonly (NormalizedLandmark|undefined)[]|undefined,timestamp:number,width:number,height:number)=>{const next=analyzer.current!.processFrame(landmarks,timestamp,width/height||1);const old=current.current;if(old.state!==next.state||old.reps!==next.reps||old.feedback!==next.feedback||old.tracking!==next.tracking||Math.abs((old.leftElbowAngle??-10)-(next.leftElbowAngle??-10))>=1||Math.abs((old.rightElbowAngle??-10)-(next.rightElbowAngle??-10))>=1){current.current=next;setAnalysis(next);}else current.current=next;return next;},[]);
 const reset=useCallback(()=>{const n=analyzer.current!.resetSession();current.current=n;setAnalysis(n);},[]),suspend=useCallback(()=>{const n=analyzer.current!.resetTracking();current.current=n;setAnalysis(n);},[]);return {analysis,onPoseFrame,reset,suspend};}
