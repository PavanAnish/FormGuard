"use client";
import { useCallback, useRef, useState } from "react";
import type { NormalizedLandmark } from "@mediapipe/tasks-vision";
import { LateralRaiseAnalyzer, type LateralRaiseAnalysis } from "@/lib/lateralRaiseAnalyzer";

const INITIAL: LateralRaiseAnalysis = { state: "ARMS_DOWN", reps: 0, leftShoulderElevation: null, rightShoulderElevation: null, symmetryDifference: null, torsoLean: null, confidence: null, tracking: "out_of_view", feedback: "Unable to assess" };
export function useLateralRaiseAnalysis() {
  const analyzerRef = useRef<LateralRaiseAnalyzer | null>(null);
  if (!analyzerRef.current) analyzerRef.current = new LateralRaiseAnalyzer();
  const [analysis, setAnalysis] = useState(INITIAL);
  const analysisRef = useRef(analysis); analysisRef.current = analysis;
  const onPoseFrame = useCallback((landmarks: readonly (NormalizedLandmark | undefined)[] | undefined, timestampMs: number, width: number, height: number) => {
    const next = analyzerRef.current!.processFrame(landmarks, timestampMs, width / height || 1);
    const previous = analysisRef.current;
    const angleChanged = (previous.leftShoulderElevation === null || next.leftShoulderElevation === null
      ? previous.leftShoulderElevation !== next.leftShoulderElevation
      : Math.abs(previous.leftShoulderElevation - next.leftShoulderElevation) >= 1) ||
      (previous.rightShoulderElevation === null || next.rightShoulderElevation === null
        ? previous.rightShoulderElevation !== next.rightShoulderElevation
        : Math.abs(previous.rightShoulderElevation - next.rightShoulderElevation) >= 1);
    if (previous.state !== next.state || previous.reps !== next.reps || previous.feedback !== next.feedback || previous.tracking !== next.tracking || angleChanged) {
      analysisRef.current = next; setAnalysis(next);
    } else analysisRef.current = next;
    return next;
  }, []);
  const reset = useCallback(() => { const next = analyzerRef.current!.resetSession(); analysisRef.current = next; setAnalysis(next); }, []);
  const suspend = useCallback(() => { const next = analyzerRef.current!.resetTracking(); analysisRef.current = next; setAnalysis(next); }, []);
  return { analysis, onPoseFrame, reset, suspend };
}
