"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CoachingFeedback } from "@/lib/coachingEngine";
import type { SquatAnalysis } from "@/lib/squatAnalyzer";
import type { PushUpAnalysis } from "@/lib/pushUpAnalyzer";
import type { BicepCurlAnalysis } from "@/lib/bicepCurlAnalyzer";
import type { JumpingJackAnalysis } from "@/lib/jumpingJackAnalyzer";
import {
  parseCompletedWorkoutSessions,
  SquatSessionAccumulator,
  summarizeAngles,
  WORKOUT_SESSIONS_KEY,
  type CompletedWorkoutSession,
} from "@/lib/workoutSessions";

export type WorkoutStatus = "idle" | "running" | "paused" | "ended";
export type WorkoutMode = "squat" | "pushup" | "curl" | "jumping_jacks" | "handraise";

interface ActiveWorkout {
  status: WorkoutStatus;
  mode: WorkoutMode;
  startedAt: number | null;
  accumulatedMs: number;
  elapsedSeconds: number;
  repetitions: number;
  bottomAngles: number[];
  jointAngles: number[];
  jointAngleMetrics: Record<string, number[]>;
  trackingInterruptions: number;
  coachingFeedback: string[];
}

const INITIAL_WORKOUT: ActiveWorkout = {
  status: "idle", mode: "squat", startedAt: null, accumulatedMs: 0, elapsedSeconds: 0,
  repetitions: 0, bottomAngles: [], jointAngles: [], jointAngleMetrics: {}, trackingInterruptions: 0, coachingFeedback: [],
};

function elapsedMs(workout: ActiveWorkout, now: number): number {
  return workout.accumulatedMs + (workout.status === "running" && workout.startedAt !== null ? now - workout.startedAt : 0);
}

function sessionId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function useWorkoutSession() {
  const [workout, setWorkout] = useState<ActiveWorkout>(INITIAL_WORKOUT);
  const [history, setHistory] = useState<CompletedWorkoutSession[]>([]);
  const workoutRef = useRef(workout);
  workoutRef.current = workout;
  const accumulatorRef = useRef<SquatSessionAccumulator | null>(null);
  if (!accumulatorRef.current) accumulatorRef.current = new SquatSessionAccumulator();
  const lastFeedbackRef = useRef("");
  const lastTrackingRef = useRef<string | null>(null);
  const pushUpAngleRef = useRef<number | null>(null);
  const curlAngleRef = useRef<number | null>(null);
  const jackArmAngleRef = useRef<number | null>(null);
  const jackLegAngleRef = useRef<number | null>(null);

  useEffect(() => {
    try {
      setHistory(parseCompletedWorkoutSessions(window.localStorage.getItem(WORKOUT_SESSIONS_KEY)));
    } catch {
      setHistory([]);
    }
  }, []);

  useEffect(() => {
    if (workout.status !== "running") return;
    const timer = window.setInterval(() => {
      const current = workoutRef.current;
      if (current.status !== "running") return;
      setWorkout({ ...current, elapsedSeconds: Math.floor(elapsedMs(current, performance.now()) / 1000) });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [workout.status]);

  const start = useCallback((mode: WorkoutMode) => {
    const currentStatus = workoutRef.current.status;
    if (currentStatus === "running" || currentStatus === "paused") return;
    const now = performance.now();
    const next: ActiveWorkout = { ...INITIAL_WORKOUT, status: "running", mode, startedAt: now };
    workoutRef.current = next;
    accumulatorRef.current!.reset();
    lastFeedbackRef.current = "";
    lastTrackingRef.current = null; pushUpAngleRef.current = null; curlAngleRef.current = null; jackArmAngleRef.current = null; jackLegAngleRef.current = null;
    setWorkout(next);
  }, []);

  const pause = useCallback(() => {
    const current = workoutRef.current;
    if (current.status !== "running") return;
    const accumulatedMs = elapsedMs(current, performance.now());
    const next = { ...current, status: "paused" as const, startedAt: null, accumulatedMs, elapsedSeconds: Math.floor(accumulatedMs / 1000) };
    workoutRef.current = next;
    setWorkout(next);
  }, []);

  const resume = useCallback(() => {
    const current = workoutRef.current;
    if (current.status !== "paused") return;
    const next = { ...current, status: "running" as const, startedAt: performance.now() };
    workoutRef.current = next;
    setWorkout(next);
  }, []);

  const reset = useCallback((mode: WorkoutMode) => {
    const next: ActiveWorkout = { ...INITIAL_WORKOUT, mode, status: "running", startedAt: performance.now() };
    workoutRef.current = next;
    accumulatorRef.current!.reset();
    lastFeedbackRef.current = "";
    lastTrackingRef.current = null; pushUpAngleRef.current = null; curlAngleRef.current = null; jackArmAngleRef.current = null; jackLegAngleRef.current = null;
    setWorkout(next);
  }, []);

  const observeCurl = useCallback((analysis: BicepCurlAnalysis) => {
    const current = workoutRef.current;
    if (current.status !== "running" || current.mode !== "curl") return;
    let next = current;
    if (lastTrackingRef.current === "tracked" && analysis.tracking !== "tracked") next = { ...next, trackingInterruptions: next.trackingInterruptions + 1 };
    lastTrackingRef.current = analysis.tracking;
    if (analysis.state === "FLEXED" && analysis.tracking === "tracked" && analysis.elbowAngle !== null) curlAngleRef.current = curlAngleRef.current === null ? analysis.elbowAngle : Math.min(curlAngleRef.current, analysis.elbowAngle);
    if (analysis.tracking !== "tracked") curlAngleRef.current = null;
    if (analysis.reps > current.repetitions) {
      next = { ...next, repetitions: analysis.reps, jointAngles: curlAngleRef.current === null ? next.jointAngles : [...next.jointAngles, curlAngleRef.current] };
      curlAngleRef.current = null;
    }
    if (analysis.feedback !== "Ready with arm extended" && analysis.feedback !== lastFeedbackRef.current) {
      lastFeedbackRef.current = analysis.feedback;
      next = { ...next, coachingFeedback: [...next.coachingFeedback, analysis.feedback].slice(-20) };
    }
    if (next !== current) { workoutRef.current = next; setWorkout(next); }
  }, []);

  const observeJumpingJacks = useCallback((analysis: JumpingJackAnalysis) => {
    const current = workoutRef.current;
    if (current.status !== "running" || current.mode !== "jumping_jacks") return;
    let next = current;
    if (lastTrackingRef.current === "tracked" && analysis.tracking !== "tracked") next = { ...next, trackingInterruptions: next.trackingInterruptions + 1 };
    lastTrackingRef.current = analysis.tracking;
    if (analysis.state === "OPEN" && analysis.tracking === "tracked") {
      if (analysis.armElevationAngle !== null) jackArmAngleRef.current = jackArmAngleRef.current === null ? analysis.armElevationAngle : Math.max(jackArmAngleRef.current, analysis.armElevationAngle);
      if (analysis.legSeparationAngle !== null) jackLegAngleRef.current = jackLegAngleRef.current === null ? analysis.legSeparationAngle : Math.min(jackLegAngleRef.current, analysis.legSeparationAngle);
    }
    if (analysis.tracking !== "tracked") { jackArmAngleRef.current = null; jackLegAngleRef.current = null; }
    if (analysis.reps > current.repetitions) {
      const measurements = { ...next.jointAngleMetrics };
      if (jackArmAngleRef.current !== null) measurements.shoulderElevation = [...(measurements.shoulderElevation ?? []), jackArmAngleRef.current];
      if (jackLegAngleRef.current !== null) measurements.hipLegSeparation = [...(measurements.hipLegSeparation ?? []), jackLegAngleRef.current];
      next = { ...next, repetitions: analysis.reps, jointAngleMetrics: measurements };
      jackArmAngleRef.current = null; jackLegAngleRef.current = null;
    }
    if (analysis.feedback !== "Ready to begin" && analysis.feedback !== lastFeedbackRef.current) {
      lastFeedbackRef.current = analysis.feedback;
      next = { ...next, coachingFeedback: [...next.coachingFeedback, analysis.feedback].slice(-20) };
    }
    if (next !== current) { workoutRef.current = next; setWorkout(next); }
  }, []);

  const observePushUp = useCallback((analysis: PushUpAnalysis) => {
    const current = workoutRef.current;
    if (current.status !== "running" || current.mode !== "pushup") return;
    let next = current;
    if (lastTrackingRef.current === "tracked" && analysis.tracking !== "tracked") next = { ...next, trackingInterruptions: next.trackingInterruptions + 1 };
    lastTrackingRef.current = analysis.tracking;
    if (analysis.state === "BOTTOM" && analysis.tracking === "tracked" && analysis.elbowAngle !== null) pushUpAngleRef.current = pushUpAngleRef.current === null ? analysis.elbowAngle : Math.min(pushUpAngleRef.current, analysis.elbowAngle);
    if (analysis.tracking !== "tracked") pushUpAngleRef.current = null;
    if (analysis.reps > current.repetitions) {
      next = { ...next, repetitions: analysis.reps, jointAngles: pushUpAngleRef.current === null ? next.jointAngles : [...next.jointAngles, pushUpAngleRef.current] };
      pushUpAngleRef.current = null;
    }
    if (analysis.feedback !== "Ready at top" && analysis.feedback !== lastFeedbackRef.current) {
      lastFeedbackRef.current = analysis.feedback;
      next = { ...next, coachingFeedback: [...next.coachingFeedback, analysis.feedback].slice(-20) };
    }
    if (next !== current) { workoutRef.current = next; setWorkout(next); }
  }, []);

  const observeSquat = useCallback((analysis: SquatAnalysis, feedback?: CoachingFeedback) => {
    const current = workoutRef.current;
    if (current.status !== "running" || current.mode !== "squat") return;
    let next = current;
    const metrics = accumulatorRef.current!.consume(analysis);
    if (metrics.changed) next = { ...next, repetitions: metrics.repetitions, bottomAngles: metrics.bottomAngles, trackingInterruptions: metrics.trackingInterruptions };
    if (feedback && feedback.eventId > 0 && feedback.message !== lastFeedbackRef.current) {
      lastFeedbackRef.current = feedback.message;
      next = { ...next, coachingFeedback: [...next.coachingFeedback, feedback.message].slice(-20) };
    }
    if (next !== current) {
      workoutRef.current = next;
      setWorkout(next);
    }
  }, []);

  const end = useCallback(() => {
    const current = workoutRef.current;
    if (current.status !== "running" && current.status !== "paused") return null;
    const totalMs = elapsedMs(current, performance.now());
    const summary = summarizeAngles(current.bottomAngles);
    const record: CompletedWorkoutSession | null = current.mode !== "handraise" ? {
      id: sessionId(), date: new Date().toISOString(), durationSeconds: Math.floor(totalMs / 1000),
      repetitions: current.repetitions, bottomAngles: current.mode === "squat" ? [...current.bottomAngles] : [], averageBottomAngle: current.mode === "squat" ? summary.average : null,
      depthDifferences: current.mode === "squat" ? summary.differences : [], trackingInterruptions: current.trackingInterruptions,
      coachingFeedback: [...current.coachingFeedback], exercise: current.mode,
      ...((current.mode === "pushup" || current.mode === "curl") ? { jointAngles: [...current.jointAngles] } : {}),
      ...(current.mode === "jumping_jacks" ? { jointAngleMetrics: Object.fromEntries(Object.entries(current.jointAngleMetrics).map(([name, angles]) => [name, [...angles]])) } : {}),
    } : null;
    if (record) {
      setHistory((existing) => {
        const next = [record, ...existing].slice(0, 50);
        try { window.localStorage.setItem(WORKOUT_SESSIONS_KEY, JSON.stringify(next)); } catch { /* Storage can be disabled or full. */ }
        return next;
      });
    }
    const next = { ...current, status: "ended" as const, startedAt: null, accumulatedMs: totalMs, elapsedSeconds: Math.floor(totalMs / 1000) };
    workoutRef.current = next;
    setWorkout(next);
    return record;
  }, []);

  const deleteHistory = useCallback((id: string) => {
    setHistory((existing) => {
      const next = existing.filter((session) => session.id !== id);
      try { window.localStorage.setItem(WORKOUT_SESSIONS_KEY, JSON.stringify(next)); } catch { /* Storage can be disabled. */ }
      return next;
    });
  }, []);

  return { workout, history, start, pause, resume, reset, end, observeSquat, observePushUp, observeCurl, observeJumpingJacks, deleteHistory };
}
