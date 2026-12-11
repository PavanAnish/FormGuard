"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Navbar } from "@/components/Navbar";
import { FITNESS_PROFILE_KEY, parseFitnessProfile } from "@/lib/fitnessProfile";
import {
  clearActiveGuidedContext,
  GUIDED_WORKOUTS_KEY,
  parseGuidedWorkouts,
  writeActiveGuidedContext,
  type GuidedSetResult,
  type GuidedWorkoutRecord,
} from "@/lib/guidedWorkout";
import { EXERCISES, localDateKey, parseWorkoutPlan, WORKOUT_PLAN_KEY, type PlanExercise, type TrackedExerciseId, type WorkoutPlan } from "@/lib/workoutPlan";
import { isCompletedWorkoutSession, parseCompletedWorkoutSessions, WORKOUT_SESSIONS_KEY, type CompletedWorkoutSession } from "@/lib/workoutSessions";
import "./guided.css";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const EXERCISE_IDS = Object.keys(EXERCISES) as TrackedExerciseId[];
type Attempt = { exerciseId: TrackedExerciseId; baseline: string[] };

function freshId() { return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`; }

export default function GuidedWorkoutPage() {
  const [plan, setPlan] = useState<WorkoutPlan | null>(null);
  const [weekday, setWeekday] = useState(0);
  const [run, setRun] = useState<GuidedWorkoutRecord | null>(null);
  const [records, setRecords] = useState<GuidedWorkoutRecord[]>([]);
  const recordsRef = useRef<GuidedWorkoutRecord[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [exerciseIndex, setExerciseIndex] = useState(0);
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [foundSession, setFoundSession] = useState<CompletedWorkoutSession | null>(null);
  const [restRemaining, setRestRemaining] = useState(0);
  const [paused, setPaused] = useState(false);
  const [notice, setNotice] = useState("");
  const [profileReady, setProfileReady] = useState(false);

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const requestedDay = Number(params.get("weekday"));
      const requestedRunId = params.get("guidedRun");
      const day = Number.isInteger(requestedDay) && requestedDay >= 0 && requestedDay <= 6 ? requestedDay : (new Date().getDay() + 6) % 7;
      setWeekday(day);
      const savedPlan = parseWorkoutPlan(window.localStorage.getItem(WORKOUT_PLAN_KEY));
      setPlan(savedPlan);
      setProfileReady(Boolean(parseFitnessProfile(window.localStorage.getItem(FITNESS_PROFILE_KEY)).experience));
      const savedRecords = parseGuidedWorkouts(window.localStorage.getItem(GUIDED_WORKOUTS_KEY));
      recordsRef.current = savedRecords;
      setRecords(savedRecords);
      const todayKey = localDateKey(new Date());
      const existingRun =
        (requestedRunId ? savedRecords.find((record) => record.id === requestedRunId) : undefined) ??
        savedRecords.find((record) => record.weekday === day && record.status === "in_progress") ??
        savedRecords.find(
          (record) =>
            record.weekday === day &&
            record.status === "completed" &&
            record.completedAt !== null &&
            localDateKey(new Date(record.completedAt)) === todayKey,
        );
      if (existingRun) {
        setRun(existingRun);
      } else {
        const initialRun: GuidedWorkoutRecord = { id: freshId(), title: savedPlan.days[day]!.title, weekday: day, startedAt: new Date().toISOString(), completedAt: null, status: "in_progress", sets: [], skippedExercises: [] };
        const nextRecords = [initialRun, ...savedRecords].slice(0, 50);
        recordsRef.current = nextRecords;
        setRecords(nextRecords);
        setRun(initialRun);
        window.localStorage.setItem(GUIDED_WORKOUTS_KEY, JSON.stringify(nextRecords));
      }
    } catch {
      const defaultPlan = parseWorkoutPlan(null);
      setPlan(defaultPlan);
      const day = (new Date().getDay() + 6) % 7;
      setWeekday(day);
      setNotice("Browser storage is unavailable. Live Training still works, but guided results may not persist.");
      setRun({ id: freshId(), title: defaultPlan.days[day]!.title, weekday: day, startedAt: new Date().toISOString(), completedAt: null, status: "in_progress", sets: [], skippedExercises: [] });
    }
    setLoaded(true);
  }, []);

  const day = plan?.days[weekday];
  const exercises = useMemo(() => day?.exercises.filter((exercise) => !exercise.skipped) ?? [], [day]);
  const currentExercise = exercises[exerciseIndex];
  const currentInfo = currentExercise ? EXERCISES[currentExercise.exerciseId] : null;
  const currentSetNumber = currentExercise ? (run?.sets.filter((entry) => entry.planExerciseId === currentExercise.id).length ?? 0) + 1 : 0;
  const isFinished = run?.status === "completed" || run?.status === "ended_early";

  const persistRun = useCallback((nextRun: GuidedWorkoutRecord) => {
    setRun(nextRun);
    const nextRecords = [nextRun, ...recordsRef.current.filter((record) => record.id !== nextRun.id)].slice(0, 50);
    recordsRef.current = nextRecords;
    setRecords(nextRecords);
    try { window.localStorage.setItem(GUIDED_WORKOUTS_KEY, JSON.stringify(nextRecords)); }
    catch { setNotice("This guided result could not be saved in browser storage."); }
  }, []);

  useEffect(() => {
    if (!run || !day) return;
    if (run.status === "in_progress" && currentExercise && !day.restDay) {
      writeActiveGuidedContext(window.localStorage, {
        guidedRunId: run.id,
        weekday,
        planExerciseId: currentExercise.id,
        setNumber: currentSetNumber,
        exerciseId: currentExercise.exerciseId,
        title: day.title,
      });
    } else {
      clearActiveGuidedContext(window.localStorage);
    }
  }, [run, day, weekday, currentExercise, currentSetNumber]);

  useEffect(() => {
    const syncFromStorage = () => {
      if (!run) return;
      try {
        const latestRecords = parseGuidedWorkouts(window.localStorage.getItem(GUIDED_WORKOUTS_KEY));
        const updated = latestRecords.find((record) => record.id === run.id);
        if (updated && (updated.status !== run.status || updated.sets.length !== run.sets.length)) {
          recordsRef.current = latestRecords;
          setRecords(latestRecords);
          setRun(updated);
          if (updated.status === "completed") {
            setAttempt(null);
            setFoundSession(null);
            setNotice("");
          }
        }
        setPlan(parseWorkoutPlan(window.localStorage.getItem(WORKOUT_PLAN_KEY)));
      } catch { /* Ignore storage read errors during background sync. */ }
    };
    window.addEventListener("storage", syncFromStorage);
    window.addEventListener("focus", syncFromStorage);
    const onVisibility = () => { if (document.visibilityState === "visible") syncFromStorage(); };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("storage", syncFromStorage);
      window.removeEventListener("focus", syncFromStorage);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [run]);

  useEffect(() => {
    if (!attempt || foundSession || paused) return;
    const poll = () => {
      try {
        if (run) {
          const latestRecords = parseGuidedWorkouts(window.localStorage.getItem(GUIDED_WORKOUTS_KEY));
          const updated = latestRecords.find((record) => record.id === run.id);
          if (updated && updated.status === "completed") {
            recordsRef.current = latestRecords;
            setRecords(latestRecords);
            setRun(updated);
            setPlan(parseWorkoutPlan(window.localStorage.getItem(WORKOUT_PLAN_KEY)));
            setAttempt(null);
            setFoundSession(null);
            setNotice("");
            return;
          }
        }
        const latest = parseCompletedWorkoutSessions(window.localStorage.getItem(WORKOUT_SESSIONS_KEY));
        const newSessions = latest.filter((session) => !attempt.baseline.includes(session.id));
        const matching = newSessions.find((session) => session.exercise === attempt.exerciseId);
        if (matching) {
          setFoundSession(matching);
          setAttempt(null);
          setNotice("");
        } else if (newSessions.length) {
          setNotice(`A ${newSessions[0]!.exercise ? EXERCISES[newSessions[0]!.exercise as TrackedExerciseId]?.name ?? "different exercise" : "different session"} session was saved. Finish a ${EXERCISES[attempt.exerciseId].name} session in the Live Training tab to log this set.`);
        }
      } catch { setNotice("Could not read the saved Live Training session. Check browser storage settings."); }
    };
    poll();
    const timer = window.setInterval(poll, 1200);
    return () => window.clearInterval(timer);
  }, [attempt, foundSession, paused, run]);

  useEffect(() => {
    if (restRemaining <= 0 || paused) return;
    const timer = window.setTimeout(() => setRestRemaining((time) => Math.max(0, time - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [restRemaining, paused]);

  const startTrackedSet = () => {
    if (!currentExercise || !currentInfo || !run || paused || restRemaining > 0 || attempt) return;
    let baseline: string[] = [];
    try { baseline = parseCompletedWorkoutSessions(window.localStorage.getItem(WORKOUT_SESSIONS_KEY)).map((session) => session.id); }
    catch { setNotice("Could not read workout history. Guided set matching needs browser storage access."); return; }
    setFoundSession(null);
    setAttempt({ exerciseId: currentExercise.exerciseId, baseline });
    setNotice(`In the Live Training tab, select ${currentInfo.name}, start the camera and workout, then end that analyzer session when you finish this set. The detected result will appear here.`);
  };

  const completeSet = () => {
    if (!currentExercise || !foundSession || !run) return;
    const result: GuidedSetResult = { id: foundSession.id, planExerciseId: currentExercise.id, exerciseId: currentExercise.exerciseId, setNumber: currentSetNumber, targetReps: currentExercise.targetReps, actualReps: foundSession.repetitions, durationSeconds: foundSession.durationSeconds, trackingInterruptions: foundSession.trackingInterruptions, completedAt: foundSession.date };
    const nextRun = { ...run, sets: [...run.sets, result] };
    persistRun(nextRun);
    setFoundSession(null);
    const needsMoreSets = currentSetNumber < currentExercise.sets;
    if (needsMoreSets) setRestRemaining(currentExercise.restSeconds);
    else if (exerciseIndex < exercises.length - 1) setExerciseIndex((index) => index + 1);
    else finishRun(nextRun, "completed");
  };

  const finishRun = (source: GuidedWorkoutRecord, status: "completed" | "ended_early") => {
    const finalRun = { ...source, status, completedAt: new Date().toISOString() };
    persistRun(finalRun);
    if (status === "completed" && source.sets.length > 0) {
      const nextPlan = { ...plan!, completedOn: [...new Set([...plan!.completedOn, localDateKey(new Date())])].slice(-120) };
      setPlan(nextPlan);
      try { window.localStorage.setItem(WORKOUT_PLAN_KEY, JSON.stringify(nextPlan)); }
      catch { setNotice("Workout results saved, but the plan completion status could not be saved."); }
    }
    setAttempt(null);
    setFoundSession(null);
  };

  const skipExercise = () => {
    if (!currentExercise || !run) return;
    if (run.sets.some((entry) => entry.planExerciseId === currentExercise.id) && !window.confirm("This exercise already has recorded sets. Skip its remaining sets?")) return;
    const nextRun = { ...run, skippedExercises: [...new Set([...run.skippedExercises, currentExercise.id])] };
    persistRun(nextRun);
    setFoundSession(null);
    setAttempt(null);
    setRestRemaining(0);
    if (exerciseIndex < exercises.length - 1) setExerciseIndex((index) => index + 1);
    else finishRun(nextRun, "completed");
  };

  const replaceExercise = (exerciseId: TrackedExerciseId) => {
    if (!plan || !day || !currentExercise) return;
    if (run?.sets.some((entry) => entry.planExerciseId === currentExercise.id) && !window.confirm("This exercise already has recorded sets. Replace the remaining work with another movement?")) return;
    const nextPlan = { ...plan, days: plan.days.map((planDay) => planDay.weekday === weekday ? { ...planDay, exercises: planDay.exercises.map((exercise) => exercise.id === currentExercise.id ? { ...exercise, exerciseId, durationMinutes: EXERCISES[exerciseId].durationMinutes } : exercise) } : planDay) };
    setPlan(nextPlan);
    try { window.localStorage.setItem(WORKOUT_PLAN_KEY, JSON.stringify(nextPlan)); }
    catch { setNotice("The replacement was selected for this session but could not be saved to your plan."); }
    setAttempt(null);
    setFoundSession(null);
  };

  const endEarly = () => {
    if (!run || !window.confirm("End this guided workout now? Saved analyzer sessions will remain in workout history.")) return;
    finishRun(run, "ended_early");
  };

  const startFreshRun = () => {
    if (!plan || !day) return;
    const fresh: GuidedWorkoutRecord = { id: freshId(), title: day.title, weekday, startedAt: new Date().toISOString(), completedAt: null, status: "in_progress", sets: [], skippedExercises: [] };
    persistRun(fresh);
    setExerciseIndex(0);
    setAttempt(null);
    setFoundSession(null);
    setRestRemaining(0);
    setPaused(false);
    setNotice("");
  };

  const totalPlannedSets = exercises.reduce((total, exercise) => total + exercise.sets, 0);
  const completedSetCount = run?.sets.length ?? 0;
  const progress = totalPlannedSets ? Math.min(100, Math.round(completedSetCount / totalPlannedSets * 100)) : 0;
  const time = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

  return <main className="guided-page">
    <Navbar current="/guided" />
    <div className="guided-wrap">
      <div className="guided-heading"><div><p className="guided-eyebrow"><span /> YOUR PLAN, ONE SET AT A TIME</p><h1>{day?.title ?? "Guided workout"}</h1><p>FormGuard will use the existing Live Training analyzer for every set. Detected reps stay separate from your targets.</p></div><span className={`guided-state${isFinished ? " is-done" : ""}`}>{isFinished ? run?.status === "completed" ? "WORKOUT COMPLETE" : "ENDED EARLY" : paused ? "PAUSED" : `${completedSetCount} / ${totalPlannedSets} SETS`}</span></div>
      {notice && <div className="guided-notice" role="status">{notice}<button type="button" onClick={() => setNotice("")} aria-label="Dismiss message">×</button></div>}
      <section className="guided-progress" aria-label="Workout progress"><div><strong>SESSION PROGRESS</strong><span>{progress}%</span></div><div className="guided-progress-track"><span style={{ width: `${progress}%` }} /></div><small>{completedSetCount} sets recorded from completed Live Training sessions · {run?.skippedExercises.length ?? 0} exercises skipped</small></section>

      {!loaded || !plan || !run ? <p className="guided-loading">Loading your saved workout…</p> : day?.restDay ? <section className="guided-empty"><span>✳</span><h2>A recovery day is on the schedule.</h2><p>Choose a workout day from your plan to start a guided session.</p><Link href="/plan">Back to Workout Plan ↗</Link></section> : isFinished ? <section className="guided-finish"><span className="guided-finish-mark">✓</span><p className="guided-eyebrow"><span /> {run.status === "completed" ? "SESSION SAVED" : "SESSION ENDED"}</p><h2>{run.status === "completed" ? "Good work. Your sets are in." : "Your workout was ended."}</h2><p>{run.sets.length} completed sets · {run.skippedExercises.length} skipped exercises. Actual repetitions and durations are saved from Live Training.</p><div className="guided-finish-actions"><Link href="/progress">View Progress ↗</Link><Link href="/plan">Back to plan ↗</Link><button type="button" className="guided-cancel-wait" onClick={startFreshRun}>Start new workout</button></div></section> : <div className="guided-layout">
        <section className="guided-current">
          <div className="guided-exercise-head"><span className="guided-number">{String(exerciseIndex + 1).padStart(2, "0")}</span><div><p className="guided-eyebrow"><span /> CURRENT EXERCISE</p><h2>{currentInfo?.name ?? "Workout complete"}</h2><span className="guided-orientation">CAMERA · {currentInfo?.orientation.toUpperCase()}</span></div></div>
          {currentExercise && currentInfo && <>
            <p className="guided-instruction">{currentInfo.instructions}</p>
            <div className="guided-targets"><div><span>SET</span><strong>{Math.min(currentSetNumber, currentExercise.sets)}<i> / {currentExercise.sets}</i></strong></div><div><span>TARGET REPS</span><strong>{currentExercise.targetReps}</strong></div><div><span>REST</span><strong>{currentExercise.restSeconds}<i> sec</i></strong></div></div>
            {restRemaining > 0 && <div className="guided-rest" role="timer"><span>REST BEFORE THE NEXT SET</span><strong>{time(restRemaining)}</strong><button type="button" onClick={() => setRestRemaining(0)}>Skip rest</button></div>}
            {foundSession ? <div className="guided-result"><p className="guided-eyebrow"><span /> LIVE TRAINING SESSION DETECTED</p><div className="guided-actual"><div><span>ACTUAL REPS</span><strong>{foundSession.repetitions}</strong></div><div><span>TARGET REPS</span><strong>{currentExercise.targetReps}</strong></div><div><span>DURATION</span><strong>{time(foundSession.durationSeconds)}</strong></div></div><p>Actual count comes from the {currentInfo.name} analyzer. It is stored separately from the target.</p><button type="button" onClick={completeSet}>Record set {currentSetNumber} <span>→</span></button></div> : <div className="guided-actions"><a className="guided-start" href={`/?guidedRun=${encodeURIComponent(run.id)}&weekday=${weekday}&exercise=${currentExercise.exerciseId}&planExerciseId=${encodeURIComponent(currentExercise.id)}&set=${currentSetNumber}`} target="formguard-live-training" onClick={(event) => { if (paused || restRemaining > 0 || attempt) { event.preventDefault(); return; } startTrackedSet(); }} aria-disabled={paused || restRemaining > 0 || !!attempt}>{attempt ? "WAITING FOR LIVE SESSION…" : "Start this set in Live Training"}<span aria-hidden="true">↗</span></a><p>In that tab, <strong>{currentInfo.name}</strong> will be selected automatically. Start the camera and workout, then click <strong>End workout</strong> when you finish — your guided workout, workout plan, and progress will all be marked complete.</p>{attempt && <button type="button" className="guided-cancel-wait" onClick={() => { setAttempt(null); setNotice("Set matching stopped. Any Live Training session remains saved in your regular history."); }}>Cancel waiting</button>}</div>}
            <div className="guided-edit-row"><label>Replace this movement<select value={currentExercise.exerciseId} disabled={Boolean(attempt)} onChange={(event) => replaceExercise(event.target.value as TrackedExerciseId)}>{EXERCISE_IDS.map((id) => <option value={id} key={id}>{EXERCISES[id].name}</option>)}</select></label><button type="button" onClick={skipExercise} disabled={Boolean(attempt)}>Skip exercise</button></div>
          </>}
        </section>
        <aside className="guided-side">
          <div className="guided-sequence-head"><div><p className="guided-eyebrow"><span /> WORKOUT SEQUENCE</p><h2>{DAYS[weekday]} <em>·</em> {day?.title}</h2></div><span>{exerciseIndex + 1} / {exercises.length}</span></div>
          <ol className="guided-sequence">{exercises.map((exercise, index) => { const info = EXERCISES[exercise.exerciseId]; const count = run.sets.filter((entry) => entry.planExerciseId === exercise.id).length; const skipped = run.skippedExercises.includes(exercise.id); return <li key={exercise.id} className={`${index === exerciseIndex ? "is-current" : ""}${skipped ? " is-skipped" : ""}${count >= exercise.sets ? " is-complete" : ""}`}><span className="guided-sequence-index">{skipped ? "–" : count >= exercise.sets ? "✓" : String(index + 1).padStart(2, "0")}</span><div><strong>{info.name}</strong><small>{skipped ? "SKIPPED" : `${count} / ${exercise.sets} SETS · ${exercise.targetReps} TARGET REPS`}</small></div><span className="guided-sequence-time">{exercise.durationMinutes} MIN</span></li>; })}</ol>
          <div className="guided-control-row"><button type="button" onClick={() => setPaused((value) => !value)} disabled={Boolean(attempt)}>{paused ? "Resume workout" : "Pause workout"}</button><button type="button" className="guided-end" onClick={endEarly}>End workout</button></div>
          {paused && <p className="guided-paused-note">If a Live Training session is running, pause it in the Live Training tab as well.</p>}
          <div className="guided-data-note"><strong>ACTUAL COUNTS ONLY</strong><p>Live Training records real detected repetitions, duration, and tracking interruptions. Targets are never counted as completed reps.</p></div>
          {records.length > 1 && <small className="guided-history-note">Previous guided sessions are saved on this device. Your saved analyzer sessions remain in workout history.</small>}
        </aside>
      </div>}
      <footer className="guided-footer"><span>FORMGUARD · POWERED BY THE EXISTING LIVE TRAINING ANALYZER</span><span>{profileReady ? "PROFILE PREFERENCES AVAILABLE" : "PROFILE OPTIONAL"}</span></footer>
    </div>
  </main>;
}
