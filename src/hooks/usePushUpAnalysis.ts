"use client";
import { useCallback, useRef, useState } from "react";
import type { NormalizedLandmark } from "@mediapipe/tasks-vision";
import { PushUpAnalyzer, type PushUpAnalysis } from "@/lib/pushUpAnalyzer";

const INITIAL: PushUpAnalysis = { state: "TOP", reps: 0, elbowAngle: null, bodyLineAngle: null, confidence: null, side: null, tracking: "out_of_view", feedback: "Side view unavailable" };
export function usePushUpAnalysis() {
  const ref = useRef<PushUpAnalyzer | null>(null);
  if (!ref.current) ref.current = new PushUpAnalyzer();
  const [analysis, setAnalysis] = useState(INITIAL);
  const analysisRef = useRef(analysis); analysisRef.current = analysis;
  const onPoseFrame = useCallback((landmarks: readonly (NormalizedLandmark | undefined)[] | undefined, timestampMs: number, width: number, height: number) => {
    const next = ref.current!.processFrame(landmarks, timestampMs, width / height || 1);
    const previous = analysisRef.current;
    const angleChanged = previous.elbowAngle === null || next.elbowAngle === null
      ? previous.elbowAngle !== next.elbowAngle
      : Math.abs(previous.elbowAngle - next.elbowAngle) >= 1;
    if (previous.state !== next.state || previous.reps !== next.reps || previous.feedback !== next.feedback || previous.tracking !== next.tracking || angleChanged) {
      analysisRef.current = next; setAnalysis(next);
    } else analysisRef.current = next;
    return next;
  }, []);
  const reset = useCallback(() => { const next = ref.current!.resetSession(); analysisRef.current = next; setAnalysis(next); }, []);
  const suspend = useCallback(() => { const next = ref.current!.resetTracking(); analysisRef.current = next; setAnalysis(next); }, []);
  return { analysis, onPoseFrame, reset, suspend };
}
