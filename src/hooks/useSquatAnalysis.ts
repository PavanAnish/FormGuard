"use client";

import { useCallback, useRef, useState } from "react";
import type { NormalizedLandmark } from "@mediapipe/tasks-vision";
import { SquatAnalyzer, type SquatAnalysis } from "@/lib/squatAnalyzer";

const INITIAL_ANALYSIS: SquatAnalysis = {
  state: "STANDING",
  reps: 0,
  kneeAngle: null,
  confidence: null,
  side: null,
  tracking: "out_of_view",
  feedback: "Move fully into camera view",
};

const ANGLE_UPDATE_INTERVAL_MS = 120;
const ANGLE_UPDATE_DELTA_DEGREES = 1;
const CONFIDENCE_UPDATE_DELTA = 0.04;

function materiallyChanged(previous: SquatAnalysis, next: SquatAnalysis): boolean {
  return previous.state !== next.state || previous.reps !== next.reps || previous.tracking !== next.tracking ||
    previous.feedback !== next.feedback || previous.side !== next.side;
}

export function useSquatAnalysis() {
  const analyzerRef = useRef<SquatAnalyzer | null>(null);
  if (!analyzerRef.current) analyzerRef.current = new SquatAnalyzer();
  const [analysis, setAnalysis] = useState<SquatAnalysis>(INITIAL_ANALYSIS);
  const lastUiUpdateRef = useRef(0);
  const analysisRef = useRef(analysis);
  analysisRef.current = analysis;

  const onPoseFrame = useCallback((
    landmarks: readonly (NormalizedLandmark | undefined)[] | undefined,
    timestampMs: number,
    videoWidth: number,
    videoHeight: number,
  ) => {
    const next = analyzerRef.current!.processFrame(landmarks, timestampMs, videoWidth / videoHeight || 1);
    const previous = analysisRef.current;
    const angleChanged = previous.kneeAngle === null || next.kneeAngle === null
      ? previous.kneeAngle !== next.kneeAngle
      : Math.abs(previous.kneeAngle - next.kneeAngle) >= ANGLE_UPDATE_DELTA_DEGREES;
    const confidenceChanged = previous.confidence === null || next.confidence === null
      ? previous.confidence !== next.confidence
      : Math.abs(previous.confidence - next.confidence) >= CONFIDENCE_UPDATE_DELTA;
    const now = performance.now();
    const urgent = materiallyChanged(previous, next);
    analysisRef.current = next;
    if (!urgent && (!angleChanged && !confidenceChanged || now - lastUiUpdateRef.current < ANGLE_UPDATE_INTERVAL_MS)) return next;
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
    const next = analyzerRef.current!.resetTracking();
    analysisRef.current = next;
    lastUiUpdateRef.current = performance.now();
    setAnalysis(next);
  }, []);

  return { analysis, onPoseFrame, reset, suspend };
}
