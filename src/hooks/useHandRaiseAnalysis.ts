"use client";

import { useCallback, useRef, useState } from "react";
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

const UI_UPDATE_INTERVAL_MS = 120;
const CONFIDENCE_UPDATE_DELTA = 0.04;

export function useHandRaiseAnalysis() {
  const analyzerRef = useRef<HandRaiseAnalyzer | null>(null);
  if (!analyzerRef.current) analyzerRef.current = new HandRaiseAnalyzer();
  const [analysis, setAnalysis] = useState<HandRaiseAnalysis>(INITIAL_ANALYSIS);
  const analysisRef = useRef(analysis);
  analysisRef.current = analysis;

  const lastUiUpdateRef = useRef(0);
  const onPoseFrame = useCallback((landmarks: readonly (NormalizedLandmark | undefined)[] | undefined) => {
    const next = analyzerRef.current!.processFrame(landmarks);
    const previous = analysisRef.current;
    const urgent = next.state !== previous.state || next.reps !== previous.reps ||
      next.leftRaised !== previous.leftRaised || next.rightRaised !== previous.rightRaised ||
      next.tracking !== previous.tracking || next.feedback !== previous.feedback;
    const confidenceChanged = previous.confidence === null || next.confidence === null
      ? previous.confidence !== next.confidence
      : Math.abs(previous.confidence - next.confidence) >= CONFIDENCE_UPDATE_DELTA;
    analysisRef.current = next;
    const now = performance.now();
    if (!urgent && (!confidenceChanged || now - lastUiUpdateRef.current < UI_UPDATE_INTERVAL_MS)) return next;
    lastUiUpdateRef.current = now;
    setAnalysis(next);
    return next;
  }, []);

  const reset = useCallback(() => {
    const next = analyzerRef.current!.resetSession();
    analysisRef.current = next;
    lastUiUpdateRef.current = performance.now();
    setAnalysis(next);
  }, []);

  const suspend = useCallback(() => {
    const next = analyzerRef.current!.suspendTracking();
    analysisRef.current = next;
    lastUiUpdateRef.current = performance.now();
    setAnalysis(next);
  }, []);

  return { analysis, onPoseFrame, reset, suspend };
}
