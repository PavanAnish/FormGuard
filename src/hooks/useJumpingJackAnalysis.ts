"use client";
import { useCallback, useRef, useState } from "react";
import type { NormalizedLandmark } from "@mediapipe/tasks-vision";
import { JumpingJackAnalyzer, type JumpingJackAnalysis } from "@/lib/jumpingJackAnalyzer";

const INITIAL: JumpingJackAnalysis = { state: "CLOSED", reps: 0, armElevationAngle: null, legSeparationAngle: null, confidence: null, tracking: "out_of_view", feedback: "Front view unavailable" };
export function useJumpingJackAnalysis() {
  const analyzerRef = useRef<JumpingJackAnalyzer | null>(null);
  if (!analyzerRef.current) analyzerRef.current = new JumpingJackAnalyzer();
  const [analysis, setAnalysis] = useState(INITIAL);
  const analysisRef = useRef(analysis); analysisRef.current = analysis;
  const onPoseFrame = useCallback((landmarks: readonly (NormalizedLandmark | undefined)[] | undefined, timestampMs: number, width: number, height: number) => {
    const next = analyzerRef.current!.processFrame(landmarks, timestampMs, width / height || 1);
    const previous = analysisRef.current;
    const armAngleChanged = previous.armElevationAngle === null || next.armElevationAngle === null
      ? previous.armElevationAngle !== next.armElevationAngle
      : Math.abs(previous.armElevationAngle - next.armElevationAngle) >= 1;
    const legAngleChanged = previous.legSeparationAngle === null || next.legSeparationAngle === null
      ? previous.legSeparationAngle !== next.legSeparationAngle
      : Math.abs(previous.legSeparationAngle - next.legSeparationAngle) >= 1;
    const angleChanged = armAngleChanged || legAngleChanged;
    if (previous.state !== next.state || previous.reps !== next.reps || previous.feedback !== next.feedback || previous.tracking !== next.tracking || angleChanged) { analysisRef.current = next; setAnalysis(next); }
    else analysisRef.current = next;
    return next;
  }, []);
  const reset = useCallback(() => { const next = analyzerRef.current!.resetSession(); analysisRef.current = next; setAnalysis(next); }, []);
  const suspend = useCallback(() => { const next = analyzerRef.current!.resetTracking(); analysisRef.current = next; setAnalysis(next); }, []);
  return { analysis, onPoseFrame, reset, suspend };
}
