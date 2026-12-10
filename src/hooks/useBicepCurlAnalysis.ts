"use client";
import { useCallback, useRef, useState } from "react";
import type { NormalizedLandmark } from "@mediapipe/tasks-vision";
import { BicepCurlAnalyzer, type BicepCurlAnalysis } from "@/lib/bicepCurlAnalyzer";

const INITIAL: BicepCurlAnalysis = { state: "EXTENDED", reps: 0, elbowAngle: null, upperArmDeviation: null, confidence: null, side: null, tracking: "out_of_view", feedback: "Arm landmarks unavailable" };
export function useBicepCurlAnalysis() {
  const analyzerRef = useRef<BicepCurlAnalyzer | null>(null);
  if (!analyzerRef.current) analyzerRef.current = new BicepCurlAnalyzer();
  const [analysis, setAnalysis] = useState(INITIAL);
  const analysisRef = useRef(analysis); analysisRef.current = analysis;
  const onPoseFrame = useCallback((landmarks: readonly (NormalizedLandmark | undefined)[] | undefined, timestampMs: number, width: number, height: number) => {
    const next = analyzerRef.current!.processFrame(landmarks, timestampMs, width / height || 1);
    const previous = analysisRef.current;
    const angleChanged = previous.elbowAngle === null || next.elbowAngle === null
      ? previous.elbowAngle !== next.elbowAngle
      : Math.abs(previous.elbowAngle - next.elbowAngle) >= 1;
    if (previous.state !== next.state || previous.reps !== next.reps || previous.feedback !== next.feedback || previous.tracking !== next.tracking || angleChanged) {
      analysisRef.current = next; setAnalysis(next);
    } else analysisRef.current = next;
    return next;
  }, []);
  const reset = useCallback(() => { const next = analyzerRef.current!.resetSession(); analysisRef.current = next; setAnalysis(next); }, []);
  const suspend = useCallback(() => { const next = analyzerRef.current!.resetTracking(); analysisRef.current = next; setAnalysis(next); }, []);
  return { analysis, onPoseFrame, reset, suspend };
}
