"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CoachingEngine, type CoachingMode, type CoachingSnapshot } from "@/lib/coachingEngine";
import type { HandRaiseAnalysis } from "@/lib/handRaiseAnalyzer";
import type { SquatAnalysis } from "@/lib/squatAnalyzer";

function sameSnapshot(a: CoachingSnapshot, b: CoachingSnapshot): boolean {
  return a.feedback.category === b.feedback.category && a.feedback.message === b.feedback.message &&
    a.feedback.eventId === b.feedback.eventId &&
    a.consistency.averageBottomAngleDegrees === b.consistency.averageBottomAngleDegrees &&
    a.consistency.depthDifferenceDegrees === b.consistency.depthDifferenceDegrees &&
    a.consistency.trend === b.consistency.trend && a.consistency.measuredReps === b.consistency.measuredReps;
}

export function useCoachingEngine(mode: CoachingMode, enabled: boolean) {
  const engineRef = useRef<CoachingEngine | null>(null);
  if (!engineRef.current) engineRef.current = new CoachingEngine(mode);
  const [snapshot, setSnapshot] = useState<CoachingSnapshot>(() => engineRef.current!.snapshot());
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;

  const publish = useCallback((next: CoachingSnapshot) => {
    if (sameSnapshot(snapshotRef.current, next)) return;
    snapshotRef.current = next;
    setSnapshot(next);
  }, []);

  const onSquatAnalysis = useCallback((analysis: SquatAnalysis) => {
    const next = engineRef.current!.consumeSquat(analysis, performance.now());
    publish(next);
    return next;
  }, [publish]);

  const onHandRaiseAnalysis = useCallback((analysis: HandRaiseAnalysis) => {
    const next = engineRef.current!.consumeHandRaise(analysis, performance.now());
    publish(next);
    return next;
  }, [publish]);

  const reset = useCallback(() => publish(engineRef.current!.reset()), [publish]);

  useEffect(() => {
    publish(engineRef.current!.setMode(mode));
  }, [mode, publish]);

  useEffect(() => {
    if (!enabled) reset();
  }, [enabled, reset]);

  return { snapshot, onSquatAnalysis, onHandRaiseAnalysis, reset };
}
