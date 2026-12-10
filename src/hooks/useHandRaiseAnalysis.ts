"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { NormalizedLandmark } from "@mediapipe/tasks-vision";
import { HandRaiseAnalyzer, type HandRaiseAnalysis } from "@/lib/handRaiseAnalyzer";

const INITIAL_ANALYSIS: HandRaiseAnalysis = {
  state: "TRACKING_LOST",
  reps: 0,
  leftRaised: null,
  rightRaised: null,
  confidence: null,
  tracking: "out_of_view",
  feedback: "Move fully into camera view",
};

export function useHandRaiseAnalysis(enabled: boolean) {
  const analyzerRef = useRef<HandRaiseAnalyzer | null>(null);
  if (!analyzerRef.current) analyzerRef.current = new HandRaiseAnalyzer();
  const [analysis, setAnalysis] = useState<HandRaiseAnalysis>(INITIAL_ANALYSIS);
  const analysisRef = useRef(analysis);
  analysisRef.current = analysis;

  const onPoseFrame = useCallback((landmarks: readonly (NormalizedLandmark | undefined)[] | undefined) => {
    const next = analyzerRef.current!.processFrame(landmarks);
    const previous = analysisRef.current;
    const changed = next.state !== previous.state || next.reps !== previous.reps ||
      next.leftRaised !== previous.leftRaised || next.rightRaised !== previous.rightRaised ||
      next.confidence !== previous.confidence || next.tracking !== previous.tracking || next.feedback !== previous.feedback;
    if (!changed) return;
    analysisRef.current = next;
    setAnalysis(next);
  }, []);

  const reset = useCallback(() => {
    const next = analyzerRef.current!.resetSession();
    analysisRef.current = next;
    setAnalysis(next);
  }, []);

  useEffect(() => {
    if (enabled) return;
    reset();
  }, [enabled, reset]);

  return { analysis, onPoseFrame, reset };
}
