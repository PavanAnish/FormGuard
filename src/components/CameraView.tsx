"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Navbar } from "@/components/Navbar";
import {
  getNextWorkoutFromPlanAndGuided,
  GUIDED_WORKOUTS_KEY,
  parseGuidedWorkouts,
  persistLiveSessionToGuidedAndPlan,
  readActiveGuidedContext,
  writeActiveGuidedContext,
  type GuidedWorkoutRecord,
  type NextWorkoutRecommendation,
} from "@/lib/guidedWorkout";
import { EXERCISES, parseWorkoutPlan, WORKOUT_PLAN_KEY } from "@/lib/workoutPlan";
import { usePoseDetection, type PoseFrameHandler } from "@/hooks/usePoseDetection";
import { useSquatAnalysis } from "@/hooks/useSquatAnalysis";
import { usePushUpAnalysis } from "@/hooks/usePushUpAnalysis";
import { useBicepCurlAnalysis } from "@/hooks/useBicepCurlAnalysis";
import { useJumpingJackAnalysis } from "@/hooks/useJumpingJackAnalysis";
import { useLateralRaiseAnalysis } from "@/hooks/useLateralRaiseAnalysis";
import { useShoulderPressAnalysis } from "@/hooks/useShoulderPressAnalysis";
import { useHighKneesAnalysis } from "@/hooks/useHighKneesAnalysis";
import { useCalfRaiseAnalysis } from "@/hooks/useCalfRaiseAnalysis";
import { useHandRaiseAnalysis } from "@/hooks/useHandRaiseAnalysis";
import { useCoachingEngine } from "@/hooks/useCoachingEngine";
import { useVoiceFeedback } from "@/hooks/useVoiceFeedback";
import { useWorkoutSession } from "@/hooks/useWorkoutSession";
import type { CompletedWorkoutSession } from "@/lib/workoutSessions";

type CameraState = "idle" | "loading" | "active" | "error";
type GuidedLaunchContext = {
  guidedRunId: string;
  weekday: number;
  planExerciseId: string | null;
  setNumber: number | null;
  title: string;
};
type ExerciseMode = "squat" | "pushup" | "curl" | "jumping_jacks" | "lateral_raise" | "shoulder_press" | "high_knees" | "calf_raise" | "handraise";

function cameraErrorMessage(error: unknown): string {
  if (error instanceof DOMException) {
    if (error.name === "NotAllowedError" || error.name === "SecurityError") {
      return "Camera access was denied. Allow camera access in your browser settings and try again.";
    }
    if (error.name === "NotFoundError" || error.name === "OverconstrainedError") {
      return "No compatible camera was found. Connect a camera and try again.";
    }
    if (error.name === "NotReadableError" || error.name === "AbortError") {
      return "Your camera is unavailable or being used by another app.";
    }
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    return "Camera access requires a secure browser context such as HTTPS or localhost.";
  }
  return "We couldn’t start your camera. Check your camera connection and try again.";
}

export function CameraView() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraRequestRef = useRef<Promise<boolean> | null>(null);
  const mountedRef = useRef(false);
  const cameraTrackEndedHandlerRef = useRef<(() => void) | null>(null);
  const [cameraState, setCameraState] = useState<CameraState>("idle");
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [exerciseMode, setExerciseMode] = useState<ExerciseMode>("squat");
  const [voiceFeedbackEnabled, setVoiceFeedbackEnabled] = useState(false);
  const [showWelcome, setShowWelcome] = useState(true);
  const [endedSession, setEndedSession] = useState<CompletedWorkoutSession | null | undefined>(undefined);
  const [showAllHistory, setShowAllHistory] = useState(false);
  const [guidedContext, setGuidedContext] = useState<GuidedLaunchContext | null>(null);
  const [guidedCompleted, setGuidedCompleted] = useState(false);
  const [completedSetCount, setCompletedSetCount] = useState<number>(0);
  const [nextWorkout, setNextWorkout] = useState<NextWorkoutRecommendation | null>(null);
  const [completionNotice, setCompletionNotice] = useState<{
    reps: number;
    durationSeconds: number;
    exerciseName: string;
    setCount: number;
    guidedTitle: string | null;
  } | null>(null);
  const session = useWorkoutSession();
  const squat = useSquatAnalysis();
  const pushUp = usePushUpAnalysis();
  const curl = useBicepCurlAnalysis();
  const jumpingJacks = useJumpingJackAnalysis();
  const lateralRaise = useLateralRaiseAnalysis();
  const shoulderPress = useShoulderPressAnalysis();
  const highKnees = useHighKneesAnalysis();
  const calfRaise = useCalfRaiseAnalysis();
  const handRaise = useHandRaiseAnalysis();
  const coaching = useCoachingEngine(exerciseMode, cameraState === "active");
  useVoiceFeedback(voiceFeedbackEnabled, coaching.snapshot.feedback);
  const onPoseFrame = useCallback<PoseFrameHandler>((landmarks, timestampMs, videoWidth, videoHeight) => {
    if (session.workout.status !== "running") return;
    if (exerciseMode === "handraise") {
      const analysis = handRaise.onPoseFrame(landmarks);
      coaching.onHandRaiseAnalysis(analysis);
    } else if (exerciseMode === "pushup") {
      const analysis = pushUp.onPoseFrame(landmarks, timestampMs, videoWidth, videoHeight);
      session.observePushUp(analysis);
    } else if (exerciseMode === "curl") {
      const analysis = curl.onPoseFrame(landmarks, timestampMs, videoWidth, videoHeight);
      session.observeCurl(analysis);
    } else if (exerciseMode === "jumping_jacks") {
      const analysis = jumpingJacks.onPoseFrame(landmarks, timestampMs, videoWidth, videoHeight);
      session.observeJumpingJacks(analysis);
    } else if (exerciseMode === "lateral_raise") {
      const analysis = lateralRaise.onPoseFrame(landmarks, timestampMs, videoWidth, videoHeight);
      session.observeLateralRaise(analysis);
    } else if (exerciseMode === "shoulder_press") {
      session.observeShoulderPress(shoulderPress.onPoseFrame(landmarks, timestampMs, videoWidth, videoHeight));
    } else if (exerciseMode === "high_knees") {
      session.observeHighKnees(highKnees.onPoseFrame(landmarks, timestampMs, videoWidth, videoHeight));
    } else if (exerciseMode === "calf_raise") {
      session.observeCalfRaise(calfRaise.onPoseFrame(landmarks, timestampMs, videoWidth, videoHeight));
    } else {
      const analysis = squat.onPoseFrame(landmarks, timestampMs, videoWidth, videoHeight);
      const coached = coaching.onSquatAnalysis(analysis);
      session.observeSquat(analysis, coached.feedback);
    }
  }, [exerciseMode, session.workout.status, session.observeSquat, session.observePushUp, session.observeCurl, session.observeJumpingJacks, session.observeLateralRaise, session.observeShoulderPress, session.observeHighKnees, session.observeCalfRaise, handRaise.onPoseFrame, squat.onPoseFrame, pushUp.onPoseFrame, curl.onPoseFrame, jumpingJacks.onPoseFrame, lateralRaise.onPoseFrame, shoulderPress.onPoseFrame, highKnees.onPoseFrame, calfRaise.onPoseFrame, coaching.onHandRaiseAnalysis, coaching.onSquatAnalysis]);
  const pose = usePoseDetection(videoRef, cameraState === "active", canvasRef, onPoseFrame);

  const releaseCamera = useCallback(() => {
    const stream = streamRef.current;
    if (stream) {
      stream.getTracks().forEach((track) => {
        const handler = cameraTrackEndedHandlerRef.current;
        if (handler) track.removeEventListener("ended", handler);
        track.stop();
      });
    }
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const stopCamera = useCallback(() => {
    releaseCamera();
    setCameraState("idle");
    setCameraError(null);
  }, [releaseCamera]);

  const startCamera = useCallback((): Promise<boolean> => {
    if (streamRef.current?.active) return Promise.resolve(true);
    if (cameraRequestRef.current) return cameraRequestRef.current;
    const request = (async (): Promise<boolean> => {
      setCameraError(null);
      if (!navigator.mediaDevices?.getUserMedia) {
        if (mountedRef.current) {
          setCameraError(cameraErrorMessage(null));
          setCameraState("error");
        }
        return false;
      }

      setCameraState("loading");
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: "user",
            width: { ideal: 640 },
            height: { ideal: 480 },
            frameRate: { ideal: 30, max: 30 },
          },
        });
        const video = videoRef.current;
        if (!mountedRef.current || !video) {
          stream.getTracks().forEach((track) => track.stop());
          return false;
        }
        streamRef.current = stream;
        cameraTrackEndedHandlerRef.current = () => {
          if (exerciseMode === "squat") squat.suspend();
          else if (exerciseMode === "pushup") pushUp.suspend();
          else if (exerciseMode === "curl") curl.suspend();
          else if (exerciseMode === "jumping_jacks") jumpingJacks.suspend();
          else if (exerciseMode === "lateral_raise") lateralRaise.suspend();
          else if (exerciseMode === "shoulder_press") shoulderPress.suspend();
          else if (exerciseMode === "high_knees") highKnees.suspend();
          else if (exerciseMode === "calf_raise") calfRaise.suspend();
          else handRaise.suspend();
          session.pause();
          releaseCamera();
          setCameraError("The camera disconnected. Reconnect it and start the camera again.");
          setCameraState("error");
        };
        stream.getTracks().forEach((track) => track.addEventListener("ended", cameraTrackEndedHandlerRef.current!, { once: true }));
        video.srcObject = stream;
        await video.play();
        if (!mountedRef.current || streamRef.current !== stream) {
          stream.getTracks().forEach((track) => track.stop());
          return false;
        }
        setCameraState("active");
        return true;
      } catch (error) {
        releaseCamera();
        if (mountedRef.current) {
          setCameraError(cameraErrorMessage(error));
          setCameraState("error");
        }
        return false;
      }
    })();
    cameraRequestRef.current = request;
    void request.finally(() => {
      if (cameraRequestRef.current === request) cameraRequestRef.current = null;
    });
    return request;
  }, [exerciseMode, handRaise.suspend, pushUp.suspend, curl.suspend, jumpingJacks.suspend, lateralRaise.suspend, shoulderPress.suspend, highKnees.suspend, calfRaise.suspend, releaseCamera, session.pause, squat.suspend]);

  const resolveGuidedContext = useCallback((): GuidedLaunchContext | null => {
    try {
      const params = new URLSearchParams(window.location.search);
      const guidedRunId = params.get("guidedRun");
      const weekdayParam = Number(params.get("weekday"));
      if (guidedRunId && Number.isInteger(weekdayParam) && weekdayParam >= 0 && weekdayParam <= 6) {
        const plan = parseWorkoutPlan(window.localStorage.getItem(WORKOUT_PLAN_KEY));
        const dayTitle = plan.days[weekdayParam]?.title ?? "Guided workout";
        const setParam = Number(params.get("set"));
        return {
          guidedRunId,
          weekday: weekdayParam,
          planExerciseId: params.get("planExerciseId"),
          setNumber: Number.isInteger(setParam) && setParam >= 1 ? setParam : null,
          title: dayTitle,
        };
      }
      const stored = readActiveGuidedContext(window.localStorage);
      if (stored) {
        const records = parseGuidedWorkouts(window.localStorage.getItem(GUIDED_WORKOUTS_KEY));
        const matchingRun = records.find((record) => record.id === stored.guidedRunId);
        if (matchingRun?.status === "in_progress") {
          return {
            guidedRunId: stored.guidedRunId,
            weekday: stored.weekday,
            planExerciseId: stored.planExerciseId,
            setNumber: stored.setNumber,
            title: stored.title,
          };
        }
      }
    } catch { /* Ignore URL or storage errors. */ }
    return null;
  }, []);

  const refreshNextWorkout = useCallback((contextOverride?: GuidedLaunchContext | null) => {
    try {
      const plan = parseWorkoutPlan(window.localStorage.getItem(WORKOUT_PLAN_KEY));
      const records = parseGuidedWorkouts(window.localStorage.getItem(GUIDED_WORKOUTS_KEY));
      const active = contextOverride !== undefined ? contextOverride : resolveGuidedContext();
      const rec = getNextWorkoutFromPlanAndGuided({
        plan,
        records,
        activeContext: active
          ? {
              guidedRunId: active.guidedRunId,
              weekday: active.weekday,
              planExerciseId: active.planExerciseId,
              setNumber: active.setNumber,
              exerciseId: exerciseMode === "handraise" ? "squat" : exerciseMode,
              title: active.title,
            }
          : null,
      });
      setNextWorkout(rec);
    } catch {
      setNextWorkout(null);
    }
  }, [exerciseMode, resolveGuidedContext]);

  useEffect(() => {
    mountedRef.current = true;
    try {
      const params = new URLSearchParams(window.location.search);
      const exercise = params.get("exercise");
      if (exercise && exercise in EXERCISES) {
        setExerciseMode(exercise as ExerciseMode);
      } else {
        const stored = readActiveGuidedContext(window.localStorage);
        if (stored && stored.exerciseId in EXERCISES) {
          const records = parseGuidedWorkouts(window.localStorage.getItem(GUIDED_WORKOUTS_KEY));
          const matchingRun = records.find((record) => record.id === stored.guidedRunId);
          if (matchingRun?.status === "in_progress") {
            setExerciseMode(stored.exerciseId);
          }
        }
      }
      const initialCtx = resolveGuidedContext();
      setGuidedContext(initialCtx);
      refreshNextWorkout(initialCtx);
    } catch { /* Ignore URL or storage parsing errors. */ }
    const syncContext = () => {
      const nextCtx = resolveGuidedContext();
      setGuidedContext(nextCtx);
      refreshNextWorkout(nextCtx);
    };
    window.addEventListener("storage", syncContext);
    window.addEventListener("focus", syncContext);
    return () => {
      mountedRef.current = false;
      window.removeEventListener("storage", syncContext);
      window.removeEventListener("focus", syncContext);
      releaseCamera();
    };
  }, [releaseCamera, resolveGuidedContext, refreshNextWorkout]);

  const isCameraActive = cameraState === "active";
  const workoutStatus = session.workout.status;
  const isWorkoutActive = workoutStatus === "running" || workoutStatus === "paused";
  const displayRepetitions = isWorkoutActive ? session.workout.repetitions : exerciseMode === "squat" ? squat.analysis.reps : exerciseMode === "pushup" ? pushUp.analysis.reps : exerciseMode === "curl" ? curl.analysis.reps : exerciseMode === "jumping_jacks" ? jumpingJacks.analysis.reps : exerciseMode === "lateral_raise" ? lateralRaise.analysis.reps : exerciseMode === "shoulder_press" ? shoulderPress.analysis.reps : exerciseMode === "high_knees" ? highKnees.analysis.reps : exerciseMode === "calf_raise" ? calfRaise.analysis.reps : handRaise.analysis.reps;
  const displayMode = exerciseMode === "squat" ? "Squat" : exerciseMode === "pushup" ? "Push-up" : exerciseMode === "curl" ? "Bicep curl" : exerciseMode === "jumping_jacks" ? "Jumping jacks" : exerciseMode === "lateral_raise" ? "Lateral raise" : exerciseMode === "shoulder_press" ? "Shoulder press" : exerciseMode === "high_knees" ? "High knees" : exerciseMode === "calf_raise" ? "Calf raise" : "HandRaise test";
  const formattedTime = `${String(Math.floor(session.workout.elapsedSeconds / 60)).padStart(2, "0")}:${String(session.workout.elapsedSeconds % 60).padStart(2, "0")}`;

  const startWorkout = useCallback(async () => {
    const cameraReady = isCameraActive || await startCamera();
    if (!cameraReady) return;
    if (exerciseMode === "squat") squat.reset();
    else if (exerciseMode === "pushup") pushUp.reset();
    else if (exerciseMode === "curl") curl.reset();
    else if (exerciseMode === "jumping_jacks") jumpingJacks.reset();
    else if (exerciseMode === "lateral_raise") lateralRaise.reset();
    else if (exerciseMode === "shoulder_press") shoulderPress.reset();
    else if (exerciseMode === "high_knees") highKnees.reset();
    else if (exerciseMode === "calf_raise") calfRaise.reset();
    else handRaise.reset();
    coaching.reset();
    setCompletionNotice(null);
    setGuidedCompleted(false);
    session.start(exerciseMode);
  }, [isCameraActive, startCamera, squat.reset, pushUp.reset, curl.reset, jumpingJacks.reset, lateralRaise.reset, shoulderPress.reset, highKnees.reset, calfRaise.reset, handRaise.reset, coaching.reset, session.start, exerciseMode]);

  const selectExercise = useCallback((mode: ExerciseMode) => {
    setExerciseMode(mode);
    if (mode === "squat") squat.reset();
    else if (mode === "pushup") pushUp.reset();
    else if (mode === "curl") curl.reset();
    else if (mode === "jumping_jacks") jumpingJacks.reset();
    else if (mode === "lateral_raise") lateralRaise.reset();
    else if (mode === "shoulder_press") shoulderPress.reset();
    else if (mode === "high_knees") highKnees.reset();
    else if (mode === "calf_raise") calfRaise.reset();
    else handRaise.reset();
    coaching.reset();
    setEndedSession(undefined);
    setCompletionNotice(null);
  }, [squat.reset, pushUp.reset, curl.reset, jumpingJacks.reset, lateralRaise.reset, shoulderPress.reset, highKnees.reset, calfRaise.reset, handRaise.reset, coaching.reset]);

  const pauseWorkout = useCallback(() => {
    session.pause();
    if (exerciseMode === "squat") squat.suspend();
    else if (exerciseMode === "pushup") pushUp.suspend();
    else if (exerciseMode === "curl") curl.suspend();
    else if (exerciseMode === "jumping_jacks") jumpingJacks.suspend();
    else if (exerciseMode === "lateral_raise") lateralRaise.suspend();
    else if (exerciseMode === "shoulder_press") shoulderPress.suspend();
    else if (exerciseMode === "high_knees") highKnees.suspend();
    else if (exerciseMode === "calf_raise") calfRaise.suspend();
    else handRaise.suspend();
  }, [session.pause, exerciseMode, squat.suspend, pushUp.suspend, curl.suspend, jumpingJacks.suspend, lateralRaise.suspend, shoulderPress.suspend, highKnees.suspend, calfRaise.suspend, handRaise.suspend]);

  const resumeWorkout = useCallback(async () => {
    const cameraReady = isCameraActive || await startCamera();
    if (!cameraReady) return;
    if (exerciseMode === "squat") squat.suspend();
    else if (exerciseMode === "pushup") pushUp.suspend();
    else if (exerciseMode === "curl") curl.suspend();
    else if (exerciseMode === "jumping_jacks") jumpingJacks.suspend();
    else if (exerciseMode === "lateral_raise") lateralRaise.suspend();
    else if (exerciseMode === "shoulder_press") shoulderPress.suspend();
    else if (exerciseMode === "high_knees") highKnees.suspend();
    else if (exerciseMode === "calf_raise") calfRaise.suspend();
    session.resume();
  }, [isCameraActive, startCamera, exerciseMode, squat.suspend, pushUp.suspend, curl.suspend, jumpingJacks.suspend, lateralRaise.suspend, shoulderPress.suspend, highKnees.suspend, calfRaise.suspend, session.resume]);

  const endWorkout = useCallback(() => {
    const saved = session.end();
    setEndedSession(saved);
    const activeContext = guidedContext ?? resolveGuidedContext();
    let setCount = 1;
    let isGuidedDone = false;
    if (saved && activeContext) {
      const updated = persistLiveSessionToGuidedAndPlan(window.localStorage, {
        guidedRunId: activeContext.guidedRunId,
        weekday: activeContext.weekday,
        planExerciseId: activeContext.planExerciseId,
        setNumber: activeContext.setNumber,
        session: saved,
      });
      setGuidedContext(activeContext);
      isGuidedDone = Boolean(updated);
      setGuidedCompleted(isGuidedDone);
      if (updated) {
        setCount = updated.sets.length;
        setCompletedSetCount(setCount);
      }
    }
    if (saved) {
      setCompletionNotice({
        reps: saved.repetitions,
        durationSeconds: saved.durationSeconds,
        exerciseName: displayMode,
        setCount,
        guidedTitle: isGuidedDone && activeContext ? activeContext.title : null,
      });
    }
    refreshNextWorkout(activeContext ?? null);
    stopCamera();
  }, [session.end, guidedContext, resolveGuidedContext, displayMode, refreshNextWorkout, stopCamera]);

  const trackNextWorkout = useCallback((rec: NextWorkoutRecommendation) => {
    selectExercise(rec.exerciseId);
    let runId = rec.guidedRunId;
    if (!runId) {
      try {
        const existingRecords = parseGuidedWorkouts(window.localStorage.getItem(GUIDED_WORKOUTS_KEY));
        const inProgress = existingRecords.find((record) => record.weekday === rec.weekday && record.status === "in_progress");
        if (inProgress) {
          runId = inProgress.id;
        } else {
          runId = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
          const newRun: GuidedWorkoutRecord = {
            id: runId,
            title: rec.dayTitle,
            weekday: rec.weekday,
            startedAt: new Date().toISOString(),
            completedAt: null,
            status: "in_progress",
            sets: [],
            skippedExercises: [],
          };
          window.localStorage.setItem(GUIDED_WORKOUTS_KEY, JSON.stringify([newRun, ...existingRecords].slice(0, 50)));
        }
      } catch {
        runId = `${Date.now()}`;
      }
    }
    const nextCtx: GuidedLaunchContext = {
      guidedRunId: runId,
      weekday: rec.weekday,
      planExerciseId: rec.planExerciseId,
      setNumber: rec.nextSetNumber,
      title: rec.dayTitle,
    };
    writeActiveGuidedContext(window.localStorage, {
      ...nextCtx,
      exerciseId: rec.exerciseId,
    });
    setGuidedContext(nextCtx);
    setGuidedCompleted(false);
    refreshNextWorkout(nextCtx);
  }, [selectExercise, refreshNextWorkout]);

  const resetWorkout = useCallback(() => {
    if (exerciseMode === "squat") squat.reset();
    else if (exerciseMode === "pushup") pushUp.reset();
    else if (exerciseMode === "curl") curl.reset();
    else if (exerciseMode === "jumping_jacks") jumpingJacks.reset();
    else if (exerciseMode === "lateral_raise") lateralRaise.reset();
    else if (exerciseMode === "shoulder_press") shoulderPress.reset();
    else if (exerciseMode === "high_knees") highKnees.reset();
    else if (exerciseMode === "calf_raise") calfRaise.reset();
    else handRaise.reset();
    coaching.reset();
    session.reset(exerciseMode);
    if (!isCameraActive) session.pause();
    setEndedSession(undefined);
    setCompletionNotice(null);
  }, [squat.reset, pushUp.reset, curl.reset, jumpingJacks.reset, lateralRaise.reset, shoulderPress.reset, highKnees.reset, calfRaise.reset, handRaise.reset, coaching.reset, session.reset, session.pause, exerciseMode, isCameraActive]);

  const visionMessage = pose.status === "initializing"
    ? "Initializing AI vision..."
    : pose.status === "detected"
      ? "Person detected"
      : pose.status === "error"
        ? pose.message ?? "AI vision couldn’t start"
        : "Move into camera view";
  const sessionStatusMessage = workoutStatus === "running"
    ? pose.status === "initializing" ? "Workout running · initializing AI vision"
      : pose.status === "detected" ? "Workout running · person detected"
        : pose.status === "error" ? "Workout running · vision unavailable"
          : "Workout running · move into camera view"
    : workoutStatus === "paused" ? "Workout paused · tracking stopped"
      : workoutStatus === "ended" ? "Session complete"
        : "Ready · start the camera, then begin your workout";
  const stateLabel = squat.analysis.state.toLowerCase();

  return (
    <main className="app-shell">
      <div className="ambient ambient-one" />
      <div className="ambient ambient-two" />
      <Navbar current="/" />

      <section className="workspace" aria-labelledby="page-title">
        <div className="intro-row">
          <div>
            <p className="eyebrow"><span className="eyebrow-line" />YOUR PERSONAL FORM COACH</p>
            <h1 id="page-title">Move with <span>confidence.</span></h1>
            <p className="intro-copy">Set up your space. FormGuard will keep an eye on your movement.</p>
          </div>
          <div className="session-chip"><span className="session-chip-icon">✳</span> {guidedContext ? `GUIDED WORKOUT · ${guidedContext.title.toUpperCase()}` : "FREE TRAINING SESSION"}</div>
        </div>

        {completionNotice && (
          <div className="workout-complete-toast" role="status" aria-live="polite">
            <div className="workout-complete-toast-main">
              <span className="workout-complete-badge">✓ {completionNotice.setCount} {completionNotice.setCount === 1 ? "SET" : "SETS"} COMPLETED</span>
              <div>
                <strong>{completionNotice.guidedTitle ? `${completionNotice.guidedTitle} · ${completionNotice.exerciseName}` : `${completionNotice.exerciseName} session saved`}</strong>
                <p>{completionNotice.reps} reps · {String(Math.floor(completionNotice.durationSeconds / 60)).padStart(2, "0")}:{String(completionNotice.durationSeconds % 60).padStart(2, "0")}{completionNotice.guidedTitle ? " · Marked complete in Guided Workout, Workout Plan, and Progress." : " · Saved to Progress."}</p>
              </div>
            </div>
            <div className="workout-complete-toast-actions">
              {completionNotice.guidedTitle && guidedContext ? (
                <>
                  <Link className="button button-secondary" href={`/guided?weekday=${guidedContext.weekday}&guidedRun=${encodeURIComponent(guidedContext.guidedRunId)}`}>Guided ↗</Link>
                  <Link className="button button-secondary" href="/plan">Plan ↗</Link>
                </>
              ) : null}
              <Link className="button button-secondary" href="/progress">Progress ↗</Link>
              {nextWorkout && !isWorkoutActive && (
                <button type="button" className="button button-start" onClick={() => trackNextWorkout(nextWorkout)}>
                  Track Next: {nextWorkout.exerciseName} →
                </button>
              )}
              <button type="button" className="text-button" onClick={() => setCompletionNotice(null)} aria-label="Dismiss workout completion notification">Dismiss</button>
            </div>
          </div>
        )}

        {nextWorkout && (
          <div className="next-workout-bar" aria-label="Next planned workout">
            <div className="next-workout-info">
              <span className="next-workout-tag">
                {nextWorkout.source === "guided"
                  ? "NEXT IN GUIDED WORKOUT"
                  : nextWorkout.isToday
                    ? "UP NEXT · TODAY'S PLAN"
                    : `UP NEXT · ${nextWorkout.weekdayLabel.toUpperCase()}`}
              </span>
              <strong>{nextWorkout.dayTitle} · {nextWorkout.exerciseName}</strong>
              <span>Set {nextWorkout.nextSetNumber} of {nextWorkout.sets} · {nextWorkout.targetReps} target reps</span>
            </div>
            <div className="next-workout-actions">
              <button
                type="button"
                className="button button-secondary"
                disabled={isWorkoutActive || (exerciseMode === nextWorkout.exerciseId && guidedContext?.guidedRunId === nextWorkout.guidedRunId && nextWorkout.guidedRunId !== null)}
                onClick={() => trackNextWorkout(nextWorkout)}
              >
                {exerciseMode === nextWorkout.exerciseId && guidedContext?.guidedRunId === nextWorkout.guidedRunId && nextWorkout.guidedRunId !== null
                  ? "Tracking now ✓"
                  : `Track ${nextWorkout.exerciseName} →`}
              </button>
              <Link className="text-button" href="/plan">View Plan ↗</Link>
            </div>
          </div>
        )}

        {showWelcome && (
          <section className="welcome-panel" aria-labelledby="welcome-title">
            <div className="welcome-copy">
              <p className="eyebrow"><span className="eyebrow-line" />YOUR FIRST SESSION</p>
              <h2 id="welcome-title">Welcome to FormGuard.</h2>
              <p>Get real-time movement feedback from your laptop camera. Pose estimation runs in your browser; video is not recorded or uploaded.</p>
            </div>
            <ol className="welcome-steps">
              <li><strong>1</strong><span><b>Set your frame</b>Place the camera around hip height and step back until your full body is visible.</span></li>
              <li><strong>2</strong><span><b>Allow camera access</b>Your browser may ask after you select Start camera or Start workout.</span></li>
              <li><strong>3</strong><span><b>Choose an exercise</b>Select an exercise, then start your session.</span></li>
            </ol>
            <button type="button" className="text-button welcome-dismiss" onClick={() => setShowWelcome(false)}>Continue to dashboard <span aria-hidden="true">→</span></button>
          </section>
        )}

        <div className="exercise-selector" role="group" aria-label="Exercise selection">
          <span className="exercise-selector-label">CHOOSE EXERCISE</span>
          <button type="button" disabled={isWorkoutActive} className={`mode-button ${exerciseMode === "squat" ? "mode-button-active" : ""}`} aria-pressed={exerciseMode === "squat"} onClick={() => selectExercise("squat")}>Squat Mode</button>
          <button type="button" disabled={isWorkoutActive} className={`mode-button ${exerciseMode === "pushup" ? "mode-button-active" : ""}`} aria-pressed={exerciseMode === "pushup"} onClick={() => selectExercise("pushup")}>Push-ups</button>
          <button type="button" disabled={isWorkoutActive} className={`mode-button ${exerciseMode === "curl" ? "mode-button-active" : ""}`} aria-pressed={exerciseMode === "curl"} onClick={() => selectExercise("curl")}>Bicep curls</button>
          <button type="button" disabled={isWorkoutActive} className={`mode-button ${exerciseMode === "jumping_jacks" ? "mode-button-active" : ""}`} aria-pressed={exerciseMode === "jumping_jacks"} onClick={() => selectExercise("jumping_jacks")}>Jumping jacks</button>
          <button type="button" disabled={isWorkoutActive} className={`mode-button ${exerciseMode === "lateral_raise" ? "mode-button-active" : ""}`} aria-pressed={exerciseMode === "lateral_raise"} onClick={() => selectExercise("lateral_raise")}>Lateral raises</button>
          <button type="button" disabled={isWorkoutActive} className={`mode-button ${exerciseMode === "shoulder_press" ? "mode-button-active" : ""}`} aria-pressed={exerciseMode === "shoulder_press"} onClick={() => selectExercise("shoulder_press")}>Shoulder press</button>
          <button type="button" disabled={isWorkoutActive} className={`mode-button ${exerciseMode === "high_knees" ? "mode-button-active" : ""}`} aria-pressed={exerciseMode === "high_knees"} onClick={() => selectExercise("high_knees")}>High knees</button>
          <button type="button" disabled={isWorkoutActive} className={`mode-button ${exerciseMode === "calf_raise" ? "mode-button-active" : ""}`} aria-pressed={exerciseMode === "calf_raise"} onClick={() => selectExercise("calf_raise")}>Calf raises</button>
          <button type="button" disabled={isWorkoutActive} className={`mode-button ${exerciseMode === "handraise" ? "mode-button-active" : ""}`} aria-pressed={exerciseMode === "handraise"} onClick={() => selectExercise("handraise")}>HandRaise Test Mode <span className="temporary-tag">TEMP</span></button>
          <span className="selected-mode">SELECTED · {displayMode.toUpperCase()}</span>
        </div>

        <div className="training-layout">
          <div className="camera-column">
          <section className="camera-panel" aria-label="Workout camera">
            <div className="panel-header">
              <div className="panel-title"><span className={`live-dot ${isCameraActive ? "live-dot-on" : ""}`} />
                <span>{isCameraActive ? "LIVE CAMERA" : "CAMERA PREVIEW"}</span>
              </div>
              <span className="resolution-label">640 × 480 · {isCameraActive ? "30 FPS TARGET" : "READY WHEN YOU ARE"}</span>
            </div>

            <div className="camera-stage">
              <video ref={videoRef} className={`camera-media ${isCameraActive ? "is-visible" : ""}`} autoPlay playsInline muted />
              <canvas ref={canvasRef} className={`camera-media pose-canvas ${isCameraActive ? "is-visible" : ""}`} aria-hidden="true" />
              {!isCameraActive && (
                <div className="camera-placeholder">
                  <div className="placeholder-orbit orbit-one" />
                  <div className="placeholder-orbit orbit-two" />
                  <div className="camera-symbol" aria-hidden="true">
                    <svg viewBox="0 0 48 48" fill="none"><rect x="5" y="12" width="27" height="24" rx="6" stroke="currentColor" strokeWidth="1.6"/><path d="m32 20 10-5v18l-10-5" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"/><circle cx="18.5" cy="24" r="5" stroke="currentColor" strokeWidth="1.6"/></svg>
                  </div>
                  <p className="placeholder-title">Your space, your pace.</p>
                  <p className="placeholder-copy">Start your camera to set up your session</p>
                </div>
              )}
              <div className="corner corner-tl" /><div className="corner corner-tr" />
              <div className="corner corner-bl" /><div className="corner corner-br" />
              {isCameraActive && <div className="camera-overlay-top"><span className="overlay-live"><span />LIVE</span><span className="overlay-resolution">640 × 480</span></div>}
              {isCameraActive && <div className="camera-overlay-bottom"><span className={`detection-indicator ${pose.status === "detected" ? "detection-indicator-on" : ""}`} />{visionMessage}{pose.status === "initializing" && <span className="processing-label">PROCESSING</span>}</div>}
            </div>

            {cameraError && <p className="error-message" role="alert">{cameraError}</p>}
            {pose.status === "error" && isCameraActive && <p className="error-message" role="alert">{pose.message}</p>}

              <div className="camera-controls">
              <div className="camera-hint"><span className="hint-icon">⌖</span><span>Frame your full body for the best experience.</span></div>
              <div className="camera-action-group">
              {isCameraActive ? (
                <button className="button button-stop" onClick={() => { if (workoutStatus === "running") pauseWorkout(); stopCamera(); }}><span className="stop-square" />Stop camera</button>
              ) : (
                <button className="button button-start" onClick={startCamera} disabled={cameraState === "loading"}>
                  {cameraState === "loading" ? <span className="spinner" /> : <span className="button-camera-icon">◉</span>}
                  {cameraState === "loading" ? "Connecting..." : "Start camera"}
                  {cameraState !== "loading" && <span className="button-arrow">↗</span>}
                </button>
              )}
              </div>
            </div>
          </section>

          {exerciseMode === "pushup" && <section className="side-card guide-card" aria-label="Push-up setup instructions"><div className="side-card-heading"><span className="card-index">00</span><span>PUSH-UP SETUP</span><span className="heading-rule" /></div><ol className="setup-list"><li><span className="setup-number">1</span><span>Place the camera at hip height, side-on to your body.</span></li><li><span className="setup-number">2</span><span>Keep the near shoulder, elbow, wrist, hip and ankle visible.</span></li><li><span className="setup-number">3</span><span>Start with arms extended, lower until your elbow bends, then return to the top.</span></li></ol><p className="insufficient-note">Tracking needs a clear side view of one shoulder, elbow, wrist, hip and ankle.</p></section>}
          {exerciseMode === "curl" && <section className="side-card guide-card" aria-label="Bicep curl setup instructions"><div className="side-card-heading"><span className="card-index">00</span><span>BICEP CURL SETUP</span><span className="heading-rule" /></div><ol className="setup-list"><li><span className="setup-number">1</span><span>Face the camera or turn slightly so one arm is clearly visible.</span></li><li><span className="setup-number">2</span><span>Keep the near shoulder, elbow, wrist and hip in frame.</span></li><li><span className="setup-number">3</span><span>Begin with the arm extended, curl until the elbow bends, then lower fully.</span></li></ol><p className="insufficient-note">The counter needs a clear view of one shoulder, elbow, wrist and hip.</p></section>}
          {exerciseMode === "jumping_jacks" && <section className="side-card guide-card" aria-label="Jumping-jack setup instructions"><div className="side-card-heading"><span className="card-index">00</span><span>JUMPING-JACK SETUP</span><span className="heading-rule" /></div><ol className="setup-list"><li><span className="setup-number">1</span><span>Face the camera and keep your full body in frame.</span></li><li><span className="setup-number">2</span><span>Keep both shoulders, wrists, hips and ankles visible.</span></li><li><span className="setup-number">3</span><span>Open by raising both arms and separating both feet, then return closed.</span></li></ol><p className="insufficient-note">Both sides of your body need to stay visible for arm and leg measurements.</p></section>}
          {exerciseMode === "lateral_raise" && <section className="side-card guide-card" aria-label="Lateral raise setup instructions"><div className="side-card-heading"><span className="card-index">00</span><span>LATERAL RAISE SETUP</span><span className="heading-rule" /></div><ol className="setup-list"><li><span className="setup-number">1</span><span>Face the camera with your upper body visible.</span></li><li><span className="setup-number">2</span><span>Keep both shoulders, elbows, wrists and hips in frame.</span></li><li><span className="setup-number">3</span><span>Begin with arms down, raise both arms outward, then lower them fully.</span></li></ol><p className="insufficient-note">Target area: shoulders and arms · Recommended view: front-facing.</p></section>}
          {exerciseMode === "shoulder_press" && <section className="side-card guide-card" aria-label="Shoulder press setup instructions"><div className="side-card-heading"><span className="card-index">00</span><span>SHOULDER PRESS SETUP</span><span className="heading-rule" /></div><ol className="setup-list"><li><span className="setup-number">1</span><span>Face the camera with your upper body visible.</span></li><li><span className="setup-number">2</span><span>Keep shoulders, elbows, wrists and hips visible on both sides.</span></li><li><span className="setup-number">3</span><span>Start with bent elbows and wrists at shoulder level; press overhead and lower back down.</span></li></ol><p className="insufficient-note">Target area: shoulders and arms · Recommended view: front-facing.</p></section>}
          {exerciseMode === "high_knees" && <section className="side-card guide-card" aria-label="High knees setup instructions"><div className="side-card-heading"><span className="card-index">00</span><span>HIGH KNEES SETUP</span><span className="heading-rule" /></div><ol className="setup-list"><li><span className="setup-number">1</span><span>Face the camera and keep hips, knees and ankles in frame.</span></li><li><span className="setup-number">2</span><span>Stand far enough back for your lower body to remain visible.</span></li><li><span className="setup-number">3</span><span>Lift one knee toward hip height, return it, then alternate sides.</span></li></ol><p className="insufficient-note">Target area: legs · Recommended view: front-facing with the lower body visible.</p></section>}
          {exerciseMode === "calf_raise" && <section className="side-card guide-card" aria-label="Calf raise setup instructions"><div className="side-card-heading"><span className="card-index">00</span><span>CALF RAISE SETUP</span><span className="heading-rule" /></div><ol className="setup-list"><li><span className="setup-number">1</span><span>Turn side-on to the camera and keep hips, knees, ankles and feet in frame.</span></li><li><span className="setup-number">2</span><span>Stand still briefly so visible foot landmarks can be assessed.</span></li><li><span className="setup-number">3</span><span>Raise both heels, then lower until your feet return to standing.</span></li></ol><p className="insufficient-note">Target area: lower legs · Side view preferred. Heel movement may be unavailable if the feet are obscured.</p></section>}
          <section className="side-card guide-card quick-setup-card" aria-label="Quick workout setup">
            <div className="side-card-heading"><span className="card-index">04</span><span>QUICK SETUP</span><span className="heading-rule" /></div>
            <ol className="setup-list">
              <li><span className="setup-number">1</span><span>Place your device at hip height</span></li>
              <li><span className="setup-number">2</span><span>Step back until your full body is in frame</span></li>
              <li><span className="setup-number">3</span><span>Find a spot with even lighting</span></li>
            </ol>
          </section>
          </div>

          <aside className="side-column">
            <section className="side-card workout-card" aria-label="Workout session controls">
              <div className="side-card-heading"><span className="card-index">01</span><span>WORKOUT SESSION</span><span className="heading-rule" /></div>
              <div className="workout-readout"><div><span>SESSION TIME</span><strong>{formattedTime}</strong></div><div><span>MODE</span><strong>{displayMode}</strong></div></div>
              <div className="workout-status-line" aria-live="polite"><span className={`tracking-indicator ${workoutStatus === "running" && pose.status === "detected" ? "tracking-tracked" : ""}`} />{sessionStatusMessage}</div>
              <div className="workout-controls">
                {workoutStatus === "idle" || workoutStatus === "ended" ? <button className="button button-start" onClick={startWorkout} disabled={cameraState === "loading"}><span className="button-camera-icon">▶</span>Start workout</button> : null}
                {workoutStatus === "running" ? <button className="button button-secondary" onClick={pauseWorkout}>Ⅱ Pause</button> : null}
                {workoutStatus === "paused" ? <button className="button button-start" onClick={resumeWorkout}>▶ Resume</button> : null}
                {isWorkoutActive && <button className="button button-secondary" onClick={endWorkout}>End workout</button>}
                {isWorkoutActive && <button className="text-button" onClick={resetWorkout}>Reset session</button>}
              </div>
            </section>

            {exerciseMode === "squat" ? (
              <section className="side-card metrics-card" aria-label="Live squat analysis">
                <div className="side-card-heading"><span className="card-index">01</span><span>LIVE SQUAT ANALYSIS</span><span className="heading-rule" /></div>
                <div className="metrics-count-row">
                  <div className="rep-count"><strong>{displayRepetitions}</strong><span>REPS</span></div>
                  <div className={`squat-state state-${stateLabel}`}><span className="state-dot" />{squat.analysis.state}</div>
                </div>
                <div className="metrics-data-row">
                  <div className="metric-value"><span>KNEE ANGLE</span><strong>{squat.analysis.kneeAngle === null ? "—" : `${Math.round(squat.analysis.kneeAngle)}°`}</strong></div>
                  <div className="metric-divider" />
                  <div className="metric-value"><span>TRACKING CONFIDENCE</span><strong>{squat.analysis.confidence === null ? "—" : `${Math.round(squat.analysis.confidence * 100)}%`}</strong></div>
                </div>
                <div className="tracking-line"><span className={`tracking-indicator tracking-${squat.analysis.tracking}`} />
                  <span>{squat.analysis.feedback}</span>
                  {squat.analysis.side && <span className="tracked-side">{squat.analysis.side} side</span>}
                </div>
                <div className="metrics-footer"><span>ENGINEERING THRESHOLDS · NOT FORM GRADING</span>{!isWorkoutActive && <button type="button" onClick={squat.reset}>Reset</button>}</div>
              </section>
            ) : exerciseMode === "pushup" ? (
              <section className="side-card metrics-card" aria-label="Live push-up analysis"><div className="side-card-heading"><span className="card-index">01</span><span>LIVE PUSH-UP ANALYSIS</span><span className="heading-rule" /></div><div className="metrics-count-row"><div className="rep-count"><strong>{displayRepetitions}</strong><span>COMPLETED REPS</span></div><div className={`squat-state state-${pushUp.analysis.state.toLowerCase()}`}><span className="state-dot" />{pushUp.analysis.state}</div></div><div className="metrics-data-row"><div className="metric-value"><span>ELBOW ANGLE · MEASURED</span><strong>{pushUp.analysis.elbowAngle === null ? "Unavailable" : `${Math.round(pushUp.analysis.elbowAngle)}°`}</strong></div><div className="metric-divider"/><div className="metric-value"><span>BODY LINE · MEASURED</span><strong>{pushUp.analysis.bodyLineAngle === null ? "Unavailable" : `${Math.round(pushUp.analysis.bodyLineAngle)}°`}</strong></div></div><div className="tracking-line"><span className={`tracking-indicator tracking-${pushUp.analysis.tracking}`} /><span>{pushUp.analysis.feedback}</span></div><div className="metrics-footer"><span>TOP → BOTTOM → TOP = ONE REP</span>{!isWorkoutActive && <button type="button" onClick={pushUp.reset}>Reset</button>}</div></section>
            ) : exerciseMode === "curl" ? (
              <section className="side-card metrics-card" aria-label="Live bicep curl analysis"><div className="side-card-heading"><span className="card-index">01</span><span>LIVE BICEP CURL ANALYSIS</span><span className="heading-rule" /></div><div className="metrics-count-row"><div className="rep-count"><strong>{displayRepetitions}</strong><span>COMPLETED REPS</span></div><div className={`squat-state state-${curl.analysis.state.toLowerCase()}`}><span className="state-dot" />{curl.analysis.state}</div></div><div className="metrics-data-row"><div className="metric-value"><span>ELBOW ANGLE · MEASURED</span><strong>{curl.analysis.elbowAngle === null ? "Unavailable" : `${Math.round(curl.analysis.elbowAngle)}°`}</strong></div><div className="metric-divider"/><div className="metric-value"><span>UPPER ARM DEVIATION · MEASURED</span><strong>{curl.analysis.upperArmDeviation === null ? "Unavailable" : `${Math.round(curl.analysis.upperArmDeviation)}°`}</strong></div></div><div className="tracking-line"><span className={`tracking-indicator tracking-${curl.analysis.tracking}`} /><span>{curl.analysis.feedback}</span>{curl.analysis.side && <span className="tracked-side">{curl.analysis.side} side</span>}</div><div className="metrics-footer"><span>EXTENDED → FLEXED → EXTENDED = ONE REP</span>{!isWorkoutActive && <button type="button" onClick={curl.reset}>Reset</button>}</div></section>
            ) : exerciseMode === "jumping_jacks" ? (
              <section className="side-card metrics-card" aria-label="Live jumping-jack analysis"><div className="side-card-heading"><span className="card-index">01</span><span>LIVE JUMPING-JACK ANALYSIS</span><span className="heading-rule" /></div><div className="metrics-count-row"><div className="rep-count"><strong>{displayRepetitions}</strong><span>COMPLETED REPS</span></div><div className={`squat-state state-${jumpingJacks.analysis.state.toLowerCase()}`}><span className="state-dot" />{jumpingJacks.analysis.state}</div></div><div className="metrics-data-row"><div className="metric-value"><span>SHOULDER ELEVATION · MEASURED</span><strong>{jumpingJacks.analysis.armElevationAngle === null ? "Unavailable" : `${Math.round(jumpingJacks.analysis.armElevationAngle)}°`}</strong></div><div className="metric-divider"/><div className="metric-value"><span>HIP / LEG ANGLE · MEASURED</span><strong>{jumpingJacks.analysis.legSeparationAngle === null ? "Unavailable" : `${Math.round(jumpingJacks.analysis.legSeparationAngle)}°`}</strong></div></div><div className="tracking-line"><span className={`tracking-indicator tracking-${jumpingJacks.analysis.tracking}`} /><span>{jumpingJacks.analysis.feedback}</span></div><div className="metrics-footer"><span>CLOSED → OPEN → CLOSED = ONE REP</span>{!isWorkoutActive && <button type="button" onClick={jumpingJacks.reset}>Reset</button>}</div></section>
            ) : exerciseMode === "lateral_raise" ? (
              <section className="side-card metrics-card" aria-label="Live lateral raise analysis"><div className="side-card-heading"><span className="card-index">01</span><span>LIVE LATERAL RAISE ANALYSIS</span><span className="heading-rule" /></div><div className="metrics-count-row"><div className="rep-count"><strong>{displayRepetitions}</strong><span>COMPLETED REPS</span></div><div className={`squat-state state-${lateralRaise.analysis.state.toLowerCase()}`}><span className="state-dot" />{lateralRaise.analysis.state.replaceAll("_", " ")}</div></div><div className="metrics-data-row"><div className="metric-value"><span>LEFT ARM ELEVATION · MEASURED</span><strong>{lateralRaise.analysis.leftShoulderElevation === null ? "Unavailable" : `${Math.round(lateralRaise.analysis.leftShoulderElevation)}°`}</strong></div><div className="metric-divider"/><div className="metric-value"><span>RIGHT ARM ELEVATION · MEASURED</span><strong>{lateralRaise.analysis.rightShoulderElevation === null ? "Unavailable" : `${Math.round(lateralRaise.analysis.rightShoulderElevation)}°`}</strong></div></div><div className="tracking-line"><span className={`tracking-indicator tracking-${lateralRaise.analysis.tracking}`} /><span>{lateralRaise.analysis.feedback}</span></div><div className="metrics-footer"><span>DOWN → TOP → DOWN = ONE REP</span>{!isWorkoutActive && <button type="button" onClick={lateralRaise.reset}>Reset</button>}</div></section>
            ) : exerciseMode === "shoulder_press" ? (
              <section className="side-card metrics-card" aria-label="Live shoulder press analysis"><div className="side-card-heading"><span className="card-index">01</span><span>LIVE SHOULDER PRESS ANALYSIS</span><span className="heading-rule" /></div><div className="metrics-count-row"><div className="rep-count"><strong>{displayRepetitions}</strong><span>COMPLETED REPS</span></div><div className={`squat-state state-${shoulderPress.analysis.state.toLowerCase()}`}><span className="state-dot" />{shoulderPress.analysis.state.replaceAll("_", " ")}</div></div><div className="metrics-data-row"><div className="metric-value"><span>LEFT ELBOW ANGLE · MEASURED</span><strong>{shoulderPress.analysis.leftElbowAngle===null?"Unable to assess":`${Math.round(shoulderPress.analysis.leftElbowAngle)}°`}</strong></div><div className="metric-divider"/><div className="metric-value"><span>RIGHT ELBOW ANGLE · MEASURED</span><strong>{shoulderPress.analysis.rightElbowAngle===null?"Unable to assess":`${Math.round(shoulderPress.analysis.rightElbowAngle)}°`}</strong></div></div><div className="tracking-line"><span className={`tracking-indicator tracking-${shoulderPress.analysis.tracking}`} /><span>{shoulderPress.analysis.feedback}</span></div><div className="metrics-footer"><span>SHOULDER LEVEL → OVERHEAD → SHOULDER LEVEL</span>{!isWorkoutActive&&<button type="button" onClick={shoulderPress.reset}>Reset</button>}</div></section>
            ) : exerciseMode === "high_knees" ? (
              <section className="side-card metrics-card" aria-label="Live high knees analysis"><div className="side-card-heading"><span className="card-index">01</span><span>LIVE HIGH KNEES ANALYSIS</span><span className="heading-rule" /></div><div className="metrics-count-row"><div className="rep-count"><strong>{displayRepetitions}</strong><span>TOTAL LIFTS</span></div><div className={`squat-state state-${highKnees.analysis.state.toLowerCase()}`}><span className="state-dot" />{highKnees.analysis.state.replaceAll("_", " ")}</div></div><div className="metrics-data-row"><div className="metric-value"><span>LEFT LEG</span><strong>{isWorkoutActive?session.workout.leftRepetitions:highKnees.analysis.leftReps}</strong></div><div className="metric-divider"/><div className="metric-value"><span>RIGHT LEG</span><strong>{isWorkoutActive?session.workout.rightRepetitions:highKnees.analysis.rightReps}</strong></div></div><div className="metrics-data-row"><div className="metric-value"><span>LEFT KNEE ANGLE · MEASURED</span><strong>{highKnees.analysis.leftKneeAngle===null?"Unable to assess":`${Math.round(highKnees.analysis.leftKneeAngle)}°`}</strong></div><div className="metric-divider"/><div className="metric-value"><span>RIGHT KNEE ANGLE · MEASURED</span><strong>{highKnees.analysis.rightKneeAngle===null?"Unable to assess":`${Math.round(highKnees.analysis.rightKneeAngle)}°`}</strong></div></div><div className="tracking-line"><span className={`tracking-indicator tracking-${highKnees.analysis.tracking}`} /><span>{highKnees.analysis.feedback}</span></div><div className="metrics-footer"><span>ALTERNATE LEFT AND RIGHT KNEE LIFTS</span>{!isWorkoutActive&&<button type="button" onClick={highKnees.reset}>Reset</button>}</div></section>
            ) : exerciseMode === "calf_raise" ? (
              <section className="side-card metrics-card" aria-label="Live calf raise analysis"><div className="side-card-heading"><span className="card-index">01</span><span>LIVE CALF RAISE ANALYSIS</span><span className="heading-rule" /></div><div className="metrics-count-row"><div className="rep-count"><strong>{displayRepetitions}</strong><span>COMPLETED REPS</span></div><div className={`squat-state state-${calfRaise.analysis.state.toLowerCase()}`}><span className="state-dot" />{calfRaise.analysis.state.replaceAll("_", " ")}</div></div><div className="metrics-data-row"><div className="metric-value"><span>LEFT ANKLE ANGLE · MEASURED</span><strong>{calfRaise.analysis.leftAnkleAngle===null?"Unable to assess":`${Math.round(calfRaise.analysis.leftAnkleAngle)}°`}</strong></div><div className="metric-divider"/><div className="metric-value"><span>RIGHT ANKLE ANGLE · MEASURED</span><strong>{calfRaise.analysis.rightAnkleAngle===null?"Unable to assess":`${Math.round(calfRaise.analysis.rightAnkleAngle)}°`}</strong></div></div><div className="metrics-data-row"><div className="metric-value"><span>LEFT KNEE ANGLE · SUPPORTING</span><strong>{calfRaise.analysis.leftKneeAngle===null?"Unable to assess":`${Math.round(calfRaise.analysis.leftKneeAngle)}°`}</strong></div><div className="metric-divider"/><div className="metric-value"><span>RIGHT KNEE ANGLE · SUPPORTING</span><strong>{calfRaise.analysis.rightKneeAngle===null?"Unable to assess":`${Math.round(calfRaise.analysis.rightKneeAngle)}°`}</strong></div></div><div className="tracking-line"><span className={`tracking-indicator tracking-${calfRaise.analysis.tracking}`} /><span>{calfRaise.analysis.feedback}</span></div><div className="metrics-footer"><span>STANDING → HEELS RAISED → STANDING</span>{!isWorkoutActive&&<button type="button" onClick={calfRaise.reset}>Reset</button>}</div></section>
            ) : (
              <section className="side-card metrics-card handraise-card" aria-label="Live hand raise analysis">
                <div className="side-card-heading"><span className="card-index">01</span><span>HAND RAISE TEST</span><span className="heading-rule" /></div>
                <div className="metrics-count-row">
                  <div className="rep-count"><strong>{handRaise.analysis.reps}</strong><span>RAISES</span></div>
                  <div className={`squat-state state-${handRaise.analysis.state.toLowerCase()}`}><span className="state-dot" />{handRaise.analysis.state.replace("_", " ")}</div>
                </div>
                <div className="hand-detection-list">
                  <div className="hand-detection-row"><span className="hand-icon">L</span><span>LEFT HAND</span><strong className={handRaise.analysis.leftRaised ? "hand-raised" : ""}>{handRaise.analysis.leftRaised === null ? "NOT TRACKED" : handRaise.analysis.leftRaised ? "RAISED" : "LOWERED"}</strong></div>
                  <div className="hand-detection-row"><span className="hand-icon">R</span><span>RIGHT HAND</span><strong className={handRaise.analysis.rightRaised ? "hand-raised" : ""}>{handRaise.analysis.rightRaised === null ? "NOT TRACKED" : handRaise.analysis.rightRaised ? "RAISED" : "LOWERED"}</strong></div>
                </div>
                <div className="tracking-line"><span className={`tracking-indicator tracking-${handRaise.analysis.tracking}`} />
                  <span>{handRaise.analysis.feedback}</span>
                  <span className="tracked-side">{handRaise.analysis.confidence === null ? "—" : `${Math.round(handRaise.analysis.confidence * 100)}%`}</span>
                </div>
                <div className="metrics-footer"><span>ONE RAISE + LOWER CYCLE = ONE REP</span>{!isWorkoutActive && <button type="button" onClick={handRaise.reset}>Reset</button>}</div>
              </section>
            )}

            <section className="side-card coaching-card" aria-label="Live coaching">
              <div className="side-card-heading"><span className="card-index">{exerciseMode === "squat" ? "02" : "02"}</span><span>LIVE COACHING</span><span className="heading-rule" /></div>
              <div className={`coach-category coach-${coaching.snapshot.feedback.category}`}>
                <span className="coach-category-dot" />{coaching.snapshot.feedback.category.replace("_", " ").toUpperCase()}
              </div>
              <p className="coach-message" aria-live="polite">{exerciseMode === "pushup" ? pushUp.analysis.feedback : exerciseMode === "curl" ? curl.analysis.feedback : exerciseMode === "jumping_jacks" ? jumpingJacks.analysis.feedback : exerciseMode === "lateral_raise" ? lateralRaise.analysis.feedback : exerciseMode === "shoulder_press" ? shoulderPress.analysis.feedback : exerciseMode === "high_knees" ? highKnees.analysis.feedback : exerciseMode === "calf_raise" ? calfRaise.analysis.feedback : coaching.snapshot.feedback.message}</p>
              {exerciseMode === "squat" && (
                <>
                  <div className="consistency-grid">
                    <div><span>AVG. BOTTOM ANGLE · MEASURED</span><strong>{coaching.snapshot.consistency.averageBottomAngleDegrees === null ? "—" : `${coaching.snapshot.consistency.averageBottomAngleDegrees.toFixed(1)}°`}</strong></div>
                    <div><span>LAST REP DIFFERENCE · MEASURED</span><strong>{coaching.snapshot.consistency.depthDifferenceDegrees === null ? "—" : `${coaching.snapshot.consistency.depthDifferenceDegrees.toFixed(1)}°`}</strong></div>
                  </div>
                  <div className="consistency-trend"><span>CONSISTENCY TREND</span><strong>{coaching.snapshot.consistency.trend.replaceAll("_", " ")}</strong></div>
                  <div className="alignment-row"><span>KNEE ALIGNMENT</span><strong>{coaching.snapshot.alignment}</strong></div>
                </>
              )}
              <div className="voice-row"><span>VOICE FEEDBACK <em>{voiceFeedbackEnabled ? "ON" : "OFF"}</em></span>
                <button type="button" className={`voice-toggle ${voiceFeedbackEnabled ? "voice-toggle-on" : ""}`} aria-pressed={voiceFeedbackEnabled} onClick={() => setVoiceFeedbackEnabled((value) => !value)}>
                  <span className="voice-toggle-knob" />{voiceFeedbackEnabled ? "Enabled" : "Enable"}
                </button>
              </div>
            </section>

          <div className="privacy-card"><span className="privacy-lock" aria-hidden="true">⌑</span><p><strong>Your privacy matters.</strong><br/>Video stays on this device and is never recorded.</p><span className="privacy-check">✓</span></div>
          </aside>
        </div>

        {workoutStatus === "ended" && session.workout.mode === exerciseMode && (
          <section className="analytics-section summary-section" aria-label="Workout session summary">
            <div className="analytics-heading"><div><p className="eyebrow"><span className="eyebrow-line" />SESSION COMPLETE</p><h2>Good work. <span>Here’s your session.</span></h2></div><button className="text-button" onClick={() => setEndedSession(undefined)}>Dismiss</button></div>
            {session.workout.mode === "handraise" ? (
              <p className="insufficient-note">HandRaise test mode is for movement testing; it is excluded from squat analytics and saved squat history.</p>
            ) : session.workout.mode === "lateral_raise" ? (
              <><div className="summary-stats"><div><span>COMPLETED REPS</span><strong>{session.workout.repetitions}</strong></div><div><span>SESSION DURATION</span><strong>{formattedTime}</strong></div><div><span>MEASURED LEFT ARM ELEVATION · PER REP</span><strong>{session.workout.jointAngleMetrics.leftArmElevation?.map((angle) => `${angle.toFixed(1)}°`).join(", ") || "Unavailable"}</strong></div><div><span>TRACKING INTERRUPTIONS</span><strong>{session.workout.trackingInterruptions}</strong></div></div><div className="summary-stats"><div><span>MEASURED RIGHT ARM ELEVATION · PER REP</span><strong>{session.workout.jointAngleMetrics.rightArmElevation?.map((angle) => `${angle.toFixed(1)}°`).join(", ") || "Unavailable"}</strong></div></div><div className="summary-coaching"><span>FEEDBACK EVENTS</span><p>{session.workout.coachingFeedback.length ? [...new Set(session.workout.coachingFeedback)].join(" · ") : "No feedback events were recorded."}</p></div></>
            ) : session.workout.mode === "shoulder_press" ? (
              <><div className="summary-stats"><div><span>COMPLETED REPS</span><strong>{session.workout.repetitions}</strong></div><div><span>SESSION DURATION</span><strong>{formattedTime}</strong></div><div><span>MEASURED LEFT ELBOW EXTENSION · PER REP</span><strong>{session.workout.jointAngleMetrics.leftElbowExtension?.map((a)=>`${a.toFixed(1)}°`).join(", ")||"Unavailable"}</strong></div><div><span>TRACKING INTERRUPTIONS</span><strong>{session.workout.trackingInterruptions}</strong></div></div><div className="summary-stats"><div><span>MEASURED RIGHT ELBOW EXTENSION · PER REP</span><strong>{session.workout.jointAngleMetrics.rightElbowExtension?.map((a)=>`${a.toFixed(1)}°`).join(", ")||"Unavailable"}</strong></div></div><div className="summary-coaching"><span>FEEDBACK EVENTS</span><p>{session.workout.coachingFeedback.length?[...new Set(session.workout.coachingFeedback)].join(" · "):"No feedback events were recorded."}</p></div></>
            ) : session.workout.mode === "high_knees" ? (
              <><div className="summary-stats"><div><span>TOTAL COMPLETED LIFTS</span><strong>{session.workout.repetitions}</strong></div><div><span>LEFT LEG LIFTS</span><strong>{session.workout.leftRepetitions}</strong></div><div><span>RIGHT LEG LIFTS</span><strong>{session.workout.rightRepetitions}</strong></div><div><span>SESSION DURATION</span><strong>{formattedTime}</strong></div><div><span>TRACKING INTERRUPTIONS</span><strong>{session.workout.trackingInterruptions}</strong></div></div><div className="summary-stats"><div><span>MEASURED LEFT KNEE ANGLES · PER LIFT</span><strong>{session.workout.jointAngleMetrics.leftKneeFlexion?.map((a)=>`${a.toFixed(1)}°`).join(", ")||"Unavailable"}</strong></div><div><span>MEASURED RIGHT KNEE ANGLES · PER LIFT</span><strong>{session.workout.jointAngleMetrics.rightKneeFlexion?.map((a)=>`${a.toFixed(1)}°`).join(", ")||"Unavailable"}</strong></div></div><div className="summary-coaching"><span>FEEDBACK EVENTS</span><p>{session.workout.coachingFeedback.length?[...new Set(session.workout.coachingFeedback)].join(" · "):"No feedback events were recorded."}</p></div></>
            ) : session.workout.mode === "calf_raise" ? (
              <><div className="summary-stats"><div><span>COMPLETED REPS</span><strong>{session.workout.repetitions}</strong></div><div><span>SESSION DURATION</span><strong>{formattedTime}</strong></div><div><span>TRACKING INTERRUPTIONS</span><strong>{session.workout.trackingInterruptions}</strong></div><div><span>MEASURED LEFT ANKLE ANGLE · PER REP</span><strong>{session.workout.jointAngleMetrics.leftAnkleAngle?.map((a)=>`${a.toFixed(1)}°`).join(", ")||"Unavailable"}</strong></div><div><span>MEASURED RIGHT ANKLE ANGLE · PER REP</span><strong>{session.workout.jointAngleMetrics.rightAnkleAngle?.map((a)=>`${a.toFixed(1)}°`).join(", ")||"Unavailable"}</strong></div></div><div className="summary-coaching"><span>FEEDBACK EVENTS</span><p>{session.workout.coachingFeedback.length?[...new Set(session.workout.coachingFeedback)].join(" · "):"No feedback events were recorded."}</p></div></>
            ) : session.workout.mode === "jumping_jacks" ? (
              <><div className="summary-stats"><div><span>COMPLETED REPS</span><strong>{session.workout.repetitions}</strong></div><div><span>SESSION DURATION</span><strong>{formattedTime}</strong></div><div><span>MEASURED SHOULDER ELEVATION ANGLES</span><strong>{session.workout.jointAngleMetrics.shoulderElevation?.map((angle) => `${angle.toFixed(1)}°`).join(", ") || "Unavailable"}</strong></div><div><span>TRACKING INTERRUPTIONS</span><strong>{session.workout.trackingInterruptions}</strong></div></div><div className="summary-stats"><div><span>MEASURED HIP / LEG ANGLES</span><strong>{session.workout.jointAngleMetrics.hipLegSeparation?.map((angle) => `${angle.toFixed(1)}°`).join(", ") || "Unavailable"}</strong></div></div><div className="summary-coaching"><span>FEEDBACK EVENTS</span><p>{session.workout.coachingFeedback.length ? [...new Set(session.workout.coachingFeedback)].join(" · ") : "No feedback events were recorded."}</p></div></>
            ) : session.workout.mode === "pushup" || session.workout.mode === "curl" ? (
              <><div className="summary-stats"><div><span>COMPLETED REPS</span><strong>{session.workout.repetitions}</strong></div><div><span>SESSION DURATION</span><strong>{formattedTime}</strong></div><div><span>MEASURED ELBOW ANGLES · PER REP</span><strong>{session.workout.jointAngles.length ? `${session.workout.jointAngles.map((angle) => `${angle.toFixed(1)}°`).join(", ")}` : "Unavailable"}</strong></div><div><span>TRACKING INTERRUPTIONS</span><strong>{session.workout.trackingInterruptions}</strong></div></div><div className="summary-coaching"><span>FEEDBACK EVENTS</span><p>{session.workout.coachingFeedback.length ? [...new Set(session.workout.coachingFeedback)].join(" · ") : "No feedback events were recorded."}</p></div></>
            ) : (
              <>
                <div className="summary-stats">
                  <div><span>COMPLETED REPS</span><strong>{session.workout.repetitions}</strong></div>
                  <div><span>SESSION DURATION</span><strong>{formattedTime}</strong></div>
                  <div><span>AVG. BOTTOM ANGLE · MEASURED</span><strong>{endedSession?.averageBottomAngle == null ? "Insufficient measurements" : `${endedSession.averageBottomAngle.toFixed(1)}°`}</strong></div>
                  <div><span>TRACKING INTERRUPTIONS</span><strong>{session.workout.trackingInterruptions}</strong></div>
                </div>
                <AngleChart angles={endedSession?.bottomAngles ?? session.workout.bottomAngles} />
                <div className="summary-coaching"><span>COACHING FEEDBACK SUMMARY</span><p>{session.workout.coachingFeedback.length ? [...new Set(session.workout.coachingFeedback)].join(" · ") : "No coaching events were recorded during this session."}</p></div>
                <p className="insufficient-note">{endedSession?.bottomAngles.length ? `Measured depth differences: ${endedSession.depthDifferences.length ? endedSession.depthDifferences.map((difference) => `${difference.toFixed(1)}°`).join(", ") : "one valid bottom measurement; another completed squat is needed for comparison."}` : "No completed squat bottom angles were measured in this session. Start the camera and complete a squat to create depth analytics."}</p>
              </>
            )}
            {guidedCompleted && guidedContext && (
              <div className="guided-complete-banner" role="status">
                <strong>GUIDED WORKOUT COMPLETED · {completedSetCount} {completedSetCount === 1 ? "SET" : "SETS"} RECORDED</strong>
                <p>This session is now marked complete in Guided Workout, Workout Plan, and Progress.</p>
                <div className="guided-complete-links">
                  <Link className="button button-secondary" href={`/guided?weekday=${guidedContext.weekday}&guidedRun=${encodeURIComponent(guidedContext.guidedRunId)}`}>Guided Workout ↗</Link>
                  <Link className="button button-secondary" href="/plan">Workout Plan ↗</Link>
                  <Link className="button button-secondary" href="/progress">Progress ↗</Link>
                </div>
              </div>
            )}
          </section>
        )}

        <div className="analytics-layout">
          <section className="analytics-section" aria-label="Workout analytics">
            <div className="analytics-heading"><div><p className="eyebrow"><span className="eyebrow-line" />MEASURED WORKOUT DATA</p><h2>Session <span>analytics.</span></h2></div><span className="analytics-caption">LOCAL TO THIS DEVICE</span></div>
            {exerciseMode === "squat" && (isWorkoutActive || workoutStatus === "ended") ? <AngleChart angles={session.workout.bottomAngles} /> : exerciseMode === "curl" && (isWorkoutActive || workoutStatus === "ended") ? <p className="insufficient-note">Measured elbow angles at completed curl flexion: {session.workout.jointAngles.length ? session.workout.jointAngles.map((angle) => `${angle.toFixed(1)}°`).join(", ") : "No completed curl measurements yet."}</p> : exerciseMode === "jumping_jacks" && (isWorkoutActive || workoutStatus === "ended") ? <p className="insufficient-note">Measured shoulder elevation: {session.workout.jointAngleMetrics.shoulderElevation?.map((angle) => `${angle.toFixed(1)}°`).join(", ") || "Unavailable"}. Hip / leg angle: {session.workout.jointAngleMetrics.hipLegSeparation?.map((angle) => `${angle.toFixed(1)}°`).join(", ") || "Unavailable"}.</p> : exerciseMode === "lateral_raise" && (isWorkoutActive || workoutStatus === "ended") ? <p className="insufficient-note">Measured left-arm elevation: {session.workout.jointAngleMetrics.leftArmElevation?.map((angle) => `${angle.toFixed(1)}°`).join(", ") || "Unavailable"}. Right-arm elevation: {session.workout.jointAngleMetrics.rightArmElevation?.map((angle) => `${angle.toFixed(1)}°`).join(", ") || "Unavailable"}.</p> : <p className="insufficient-note">Live measured joint angles will appear here after a completed repetition.</p>}
            <p className="analytics-footnote">Displayed angles are measured from visible landmarks and recorded when a repetition completes. No estimates are added.</p>
          </section>
          <section className="analytics-section history-section" aria-label="Previous workout sessions">
            <div className="analytics-heading"><div><p className="eyebrow"><span className="eyebrow-line" />ON THIS DEVICE</p><h2>Previous <span>sessions.</span></h2></div><span className="history-count">{session.history.length} SAVED</span></div>
            {session.history.length ? <><ul className="history-list">{(showAllHistory ? session.history : session.history.slice(0, 5)).map((item) => <li key={item.id}>
              <div className="history-date"><strong>{new Date(item.date).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}</strong><span>{new Date(item.date).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}</span></div>
              <div className="history-numbers"><strong>{item.exercise === "pushup" ? "Push-up" : item.exercise === "curl" ? "Bicep curl" : item.exercise === "jumping_jacks" ? "Jumping jacks" : item.exercise === "lateral_raise" ? "Lateral raise" : item.exercise === "shoulder_press" ? "Shoulder press" : item.exercise === "high_knees" ? "High knees" : item.exercise === "calf_raise" ? "Calf raise" : "Squat"} <small>EXERCISE</small></strong><strong>{item.repetitions} <small>REPS</small></strong><strong>{Math.floor(item.durationSeconds / 60)}:{String(item.durationSeconds % 60).padStart(2, "0")} <small>TIME</small></strong></div>
              <button className="text-button" aria-label={`Delete session from ${new Date(item.date).toLocaleDateString()}`} onClick={() => session.deleteHistory(item.id)}>Delete</button>
            </li>)}</ul>{session.history.length > 5 && <button className="button button-start history-toggle" type="button" aria-expanded={showAllHistory} onClick={() => setShowAllHistory((expanded) => !expanded)}>{showAllHistory ? "Show recent sessions" : `View all sessions · ${session.history.length}`}</button>}</> : <p className="insufficient-note">Completed workout sessions saved on this device will appear here.</p>}
          </section>
        </div>

        <section className="analytics-section demo-section" aria-label="About FormGuard and how it works">
          <div className="analytics-heading"><div><p className="eyebrow"><span className="eyebrow-line" />ABOUT / HOW IT WORKS</p><h2>How FormGuard <span>reads movement.</span></h2></div><span className="analytics-caption">NO SIMULATED LIVE RESULTS</span></div>
          <div className="demo-steps"><article><span>01</span><h3>MediaPipe pose estimation</h3><p>MediaPipe Tasks Vision processes live frames in your browser and detects visible body landmarks. Video stays on this device.</p></article><article><span>02</span><h3>Landmarks &amp; joint angles</h3><p>For squat analysis, the most visible hip, knee and ankle landmarks are used to calculate a measured 2D knee angle.</p></article><article><span>03</span><h3>Rule-based repetition counting</h3><p>The analyzer follows movement phases and counts only after it observes a complete standing, descent, bottom, ascent and standing sequence.</p></article><article><span>04</span><h3>Real-time feedback</h3><p>Feedback responds to tracking visibility and measured movement state. It does not provide medical advice or claim to assess injury risk.</p></article></div>
        </section>

        <footer className="page-footer"><span>FORMGUARD <span className="footer-separator">/</span> MOVE WELL, FEEL GOOD.</span><span>BUILT FOR YOUR EVERYDAY BEST <span className="footer-heart">♥</span></span></footer>
      </section>
    </main>
  );
}

function AngleChart({ angles }: { angles: readonly number[] }) {
  const width = 640;
  const height = 170;
  const pad = { left: 38, right: 14, top: 14, bottom: 30 };
  if (!angles.length) return <div className="chart-empty"><span>—</span><p>No completed squat measurements yet.</p></div>;
  const x = (index: number) => angles.length === 1 ? width / 2 : pad.left + index * (width - pad.left - pad.right) / (angles.length - 1);
  const y = (angle: number) => pad.top + (180 - angle) / 180 * (height - pad.top - pad.bottom);
  const points = angles.map((angle, index) => `${x(index)},${y(angle)}`).join(" ");
  return <div className="angle-chart-wrap"><svg className="angle-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Measured bottom knee angle chart with ${angles.length} completed repetitions`}>
    {[0, 1, 2, 3].map((step) => { const angle = 180 - step * 60; const yy = y(angle); return <g key={step}><line x1={pad.left} x2={width - pad.right} y1={yy} y2={yy} className="chart-grid"/><text x={pad.left - 8} y={yy + 4} textAnchor="end" className="chart-label">{angle}°</text></g>; })}
    {angles.length > 1 && <polyline points={points} className="chart-line"/>}
    {angles.map((angle, index) => <g key={`${index}-${angle}`}><circle cx={x(index)} cy={y(angle)} r="4.5" className="chart-point"/><text x={x(index)} y={height - 8} textAnchor="middle" className="chart-label">{index + 1}</text></g>)}
  </svg><div className="chart-axis-caption"><span>ANGLE · DEGREES</span><span>COMPLETED REPETITION</span></div></div>;
}
