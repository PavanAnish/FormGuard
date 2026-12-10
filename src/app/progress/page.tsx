"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { GUIDED_WORKOUTS_KEY, parseGuidedWorkouts, type GuidedWorkoutRecord } from "@/lib/guidedWorkout";
import { EXERCISES, localDateKey, parseWorkoutPlan, WORKOUT_PLAN_KEY, createDefaultWorkoutPlan, type TrackedExerciseId, type WorkoutPlan } from "@/lib/workoutPlan";
import { parseCompletedWorkoutSessions, WORKOUT_SESSIONS_KEY, type CompletedWorkoutSession } from "@/lib/workoutSessions";
import { DIFFICULTY_LEVELS, parseWorkoutDifficulty, upsertWorkoutDifficulty, WORKOUT_DIFFICULTY_KEY, type WorkoutDifficulty, type WorkoutDifficultyFeedback } from "@/lib/workoutDifficulty";
import "./progress.css";

type ActivityItem = { id: string; type: "guided" | "session"; title: string; date: string; status: string; sessions: CompletedWorkoutSession[]; sessionIds: string[] };
const difficultyLabels: Record<WorkoutDifficulty, string> = { easy: "Easy", moderate: "Moderate", hard: "Hard", very_hard: "Very hard" };
const exerciseLabels: Record<string, string> = { squat: "Squat", pushup: "Push-up", curl: "Bicep curl", jumping_jacks: "Jumping jacks", lateral_raise: "Lateral raise", shoulder_press: "Shoulder press", high_knees: "High knees", calf_raise: "Calf raise" };

function dateLabel(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "Date unavailable";
}

function durationLabel(seconds: number) {
  const mins = Math.floor(seconds / 60);
  const remaining = Math.floor(seconds % 60);
  return mins ? `${mins}m ${remaining}s` : `${remaining}s`;
}

function sevenDayKeys(today: Date) {
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(today);
    date.setDate(today.getDate() - (6 - index));
    return date;
  });
}

export default function ProgressPage() {
  const [sessions, setSessions] = useState<CompletedWorkoutSession[]>([]);
  const [guided, setGuided] = useState<GuidedWorkoutRecord[]>([]);
  const [feedback, setFeedback] = useState<WorkoutDifficultyFeedback[]>([]);
  const [plan, setPlan] = useState<WorkoutPlan>(() => createDefaultWorkoutPlan());
  const [today, setToday] = useState<Date>(() => new Date(2000, 0, 3));
  const [loaded, setLoaded] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    try {
      setSessions(parseCompletedWorkoutSessions(window.localStorage.getItem(WORKOUT_SESSIONS_KEY)));
      setGuided(parseGuidedWorkouts(window.localStorage.getItem(GUIDED_WORKOUTS_KEY)));
      setFeedback(parseWorkoutDifficulty(window.localStorage.getItem(WORKOUT_DIFFICULTY_KEY)));
      setPlan(parseWorkoutPlan(window.localStorage.getItem(WORKOUT_PLAN_KEY)));
    } catch { setNotice("Browser storage is unavailable. Progress will appear when local workout data is accessible."); }
    setToday(new Date());
    setLoaded(true);
  }, []);

  const activity = useMemo(() => {
    const sessionMap = new Map(sessions.map((session) => [session.id, session]));
    const allSessionMap = new Map(sessionMap);
    const linkedIds = new Set<string>();
    const items: ActivityItem[] = [];
    for (const workout of guided) {
      const matched = workout.sets.map((set) => {
        linkedIds.add(set.id);
        const saved = sessionMap.get(set.id);
        const actual = saved ?? { id: set.id, date: set.completedAt, durationSeconds: set.durationSeconds, repetitions: set.actualReps, bottomAngles: [], averageBottomAngle: null, depthDifferences: [], trackingInterruptions: set.trackingInterruptions, coachingFeedback: [], exercise: set.exerciseId };
        allSessionMap.set(actual.id, actual);
        return actual;
      });
      const date = workout.completedAt ?? workout.sets.at(-1)?.completedAt ?? workout.startedAt;
      if (workout.sets.length || workout.status !== "in_progress") items.push({ id: workout.id, type: "guided", title: workout.title, date, status: workout.status, sessions: matched, sessionIds: workout.sets.map((set) => set.id) });
    }
    for (const session of sessions) if (!linkedIds.has(session.id)) {
      const name = session.exercise ? exerciseLabels[session.exercise] ?? "Workout" : "Workout session";
      items.push({ id: session.id, type: "session", title: name, date: session.date, status: "completed", sessions: [session], sessionIds: [session.id] });
    }
    return { items: items.sort((a, b) => Date.parse(b.date) - Date.parse(a.date)), allSessions: [...allSessionMap.values()] };
  }, [sessions, guided]);

  const todayKey = localDateKey(today);
  const weekStart = new Date(today);
  weekStart.setDate(today.getDate() - 6);
  const weekStartKey = localDateKey(weekStart);
  const weeklySessions = activity.allSessions.filter((session) => {
    const key = localDateKey(new Date(session.date));
    return key >= weekStartKey && key <= todayKey;
  });
  const weeklyItems = activity.items.filter((item) => {
    const key = localDateKey(new Date(item.date));
    return key >= weekStartKey && key <= todayKey && item.status !== "in_progress" && item.sessions.length > 0;
  });
  const completedWorkouts = activity.items.filter((item) => item.status === "completed" && item.sessions.length > 0).length;
  const plannedDays = plan.days.filter((day) => !day.restDay).length;
  const markedPlanDays = plan.completedOn.filter((date) => date >= weekStartKey && date <= todayKey).length;
  const planCompletion = plannedDays ? Math.min(100, Math.round(markedPlanDays / plannedDays * 100)) : 0;
  const totalReps = activity.allSessions.reduce((sum, session) => sum + session.repetitions, 0);
  const totalSeconds = activity.allSessions.reduce((sum, session) => sum + session.durationSeconds, 0);
  const exerciseStats = new Map<string, { sessions: number; reps: number; duration: number }>();
  for (const session of activity.allSessions) {
    const id = session.exercise ?? "unknown";
    const current = exerciseStats.get(id) ?? { sessions: 0, reps: 0, duration: 0 };
    exerciseStats.set(id, { sessions: current.sessions + 1, reps: current.reps + session.repetitions, duration: current.duration + session.durationSeconds });
  }
  const activityDays = sevenDayKeys(today).map((date) => {
    const key = localDateKey(date);
    const count = weeklySessions.filter((session) => localDateKey(new Date(session.date)) === key).length;
    return { key, label: date.toLocaleDateString(undefined, { weekday: "short" }), count };
  });
  const maxDayCount = Math.max(1, ...activityDays.map((day) => day.count));

  const reportDifficulty = (item: ActivityItem, difficulty: WorkoutDifficulty) => {
    if (!item.sessionIds.length) return;
    const next = upsertWorkoutDifficulty(feedback, { activityType: item.type, activityId: item.id, sessionIds: item.sessionIds, difficulty });
    try { window.localStorage.setItem(WORKOUT_DIFFICULTY_KEY, JSON.stringify(next)); setFeedback(next); setNotice("Thanks. Your difficulty rating is saved on this device and may help the Coach make conservative suggestions."); }
    catch { setNotice("Could not save your rating. Check your browser storage settings."); }
  };

  const ratingFor = (item: ActivityItem) => feedback.find((entry) => entry.id === `${item.type}:${item.id}`)?.difficulty ?? null;

  return <main className="progress-page">
    <header className="progress-topbar"><Link className="progress-brand" href="/plan"><span className="progress-brand-mark"><i /></span>FORMGUARD<span className="progress-brand-light"> / PROGRESS</span></Link><nav aria-label="FormGuard sections" className="progress-nav"><Link href="/coach">AI Coach</Link><Link href="/plan">Workout Plan</Link><Link href="/progress" aria-current="page">Progress</Link><Link href="/profile">Profile</Link><Link href="/">Live Training <span aria-hidden="true">↗</span></Link></nav></header>
    <div className="progress-wrap">
      <section className="progress-intro"><div><p className="progress-eyebrow"><span /> YOUR TRAINING, AS RECORDED</p><h1>Progress <em>&amp; history</em></h1><p className="progress-lede">A clear view of saved workouts, detected repetitions, and your own session feedback.</p></div><div className="progress-date">TODAY · {today.toLocaleDateString(undefined, { month: "short", day: "numeric" }).toUpperCase()}</div></section>
      {notice && <div className="progress-notice" role="status">{notice}<button type="button" onClick={() => setNotice("")} aria-label="Dismiss notice">×</button></div>}
      {!loaded ? <p className="progress-loading">Loading saved progress…</p> : <>
        <section className="progress-stats" aria-label="Workout summary"><article><span>COMPLETED WORKOUTS</span><strong>{completedWorkouts}</strong><small>Guided plans completed and standalone saved sessions</small></article><article><span>WORKOUTS THIS WEEK</span><strong>{weeklyItems.length}</strong><small>Saved workout records in the last seven days</small></article><article><span>EXERCISE SESSIONS</span><strong>{activity.allSessions.length}</strong><small>Saved Live Training analyzer sessions</small></article><article><span>DETECTED REPS</span><strong>{totalReps}</strong><small>Actual analyzer counts across saved sessions</small></article></section>

        <div className="progress-main-grid">
          <section className="progress-panel progress-weekly"><header className="progress-panel-head"><div><p className="progress-eyebrow"><span /> LAST SEVEN DAYS</p><h2>Weekly activity</h2></div><span className="progress-panel-mark">✳</span></header><p className="progress-panel-copy">Saved analyzer sessions by day. One guided set corresponds to one saved session.</p><div className="progress-bars" role="img" aria-label={`Daily saved sessions: ${activityDays.map((day) => `${day.label} ${day.count}`).join(", ")}`}>{activityDays.map((day) => <div className="progress-bar-day" key={day.key}><strong>{day.count || ""}</strong><div className="progress-bar-track"><span style={{ height: `${day.count ? Math.max(8, Math.round(day.count / maxDayCount * 100)) : 0}%` }} /></div><small>{day.label}</small></div>)}</div><div className="progress-consistency"><div><span>PLAN DAYS MARKED COMPLETE</span><strong>{markedPlanDays} / {plannedDays} · {planCompletion}%</strong></div><div className="progress-consistency-track"><span style={{ width: `${planCompletion}%` }} /></div><small>Based on your plan's completion marks; those marks may be entered manually.</small></div></section>

          <section className="progress-panel progress-total"><header className="progress-panel-head"><div><p className="progress-eyebrow"><span /> ALL SAVED SESSIONS</p><h2>Measured activity</h2></div></header><div className="progress-measure"><span>TOTAL SESSION TIME</span><strong>{Math.floor(totalSeconds / 60)}<i> min</i></strong></div><div className="progress-measure"><span>SESSIONS THIS WEEK</span><strong>{weeklySessions.length}</strong></div><div className="progress-measure"><span>TRACKING INTERRUPTIONS · ALL TIME</span><strong>{activity.allSessions.reduce((sum, session) => sum + session.trackingInterruptions, 0)}</strong></div><p className="progress-footnote">Repetition counts, time, and interruptions come from completed analyzer sessions stored on this device.</p></section>
        </div>

        <section className="progress-section"><header className="progress-section-head"><div><p className="progress-eyebrow"><span /> EXERCISE BY EXERCISE</p><h2>Repetition history</h2></div><p>Counts below are detected repetitions, not workout targets.</p></header>
          {exerciseStats.size ? <div className="progress-exercise-grid">{[...exerciseStats.entries()].sort((a, b) => b[1].reps - a[1].reps).map(([id, stats]) => <article className="progress-exercise-card" key={id}><div><span className="progress-exercise-icon">{EXERCISES[id as TrackedExerciseId] ? "✓" : "·"}</span><div><strong>{exerciseLabels[id] ?? "Exercise not recorded"}</strong><small>{stats.sessions} SAVED SESSION{stats.sessions === 1 ? "" : "S"}</small></div></div><div className="progress-exercise-values"><strong>{stats.reps}<small>DETECTED REPS</small></strong><strong>{durationLabel(stats.duration)}<small>SESSION TIME</small></strong></div></article>)}</div> : <div className="progress-empty"><span>✳</span><div><strong>No workout sessions yet.</strong><p>Start a free or guided session and your real analyzer results will appear here.</p></div><Link href="/plan">Choose a workout ↗</Link></div>}
        </section>

        <section className="progress-section progress-history-section"><header className="progress-section-head"><div><p className="progress-eyebrow"><span /> RECENT ACTIVITY</p><h2>Workout history</h2></div><p>{activity.items.length} workout record{activity.items.length === 1 ? "" : "s"} from this device</p></header>
          {activity.items.length ? <div className="progress-history-list">{activity.items.slice(0, 30).map((item) => {
            const reps = item.sessions.reduce((sum, session) => sum + session.repetitions, 0);
            const duration = item.sessions.reduce((sum, session) => sum + session.durationSeconds, 0);
            const interruptions = item.sessions.reduce((sum, session) => sum + session.trackingInterruptions, 0);
            const exercises = [...new Set(item.sessions.map((session) => session.exercise).filter((id): id is NonNullable<CompletedWorkoutSession["exercise"]> => Boolean(id)))];
            const rating = ratingFor(item);
            const allowedToRate = item.status !== "in_progress" && item.sessionIds.length > 0;
            const measured = item.sessions.flatMap((session) => [
              ...(session.bottomAngles.length ? [`squat bottom angle: ${session.bottomAngles.map((angle) => `${Math.round(angle)}°`).join(", ")}`] : []),
              ...(session.jointAngles?.length ? [`measured joint angles: ${session.jointAngles.map((angle) => `${Math.round(angle)}°`).join(", ")}`] : []),
              ...Object.entries(session.jointAngleMetrics ?? {}).flatMap(([name, angles]) => angles.length ? [`${name.replaceAll(/([A-Z])/g, " $1").toLowerCase()}: ${angles.map((angle) => `${Math.round(angle)}°`).join(", ")}`] : []),
            ]);
            return <article className="progress-history-card" key={`${item.type}-${item.id}`}><div className="progress-history-main"><div className="progress-history-date"><span>{item.type === "guided" ? "GUIDED" : "FREE"}</span><time dateTime={item.date}>{dateLabel(item.date)}</time></div><div className="progress-history-title"><strong>{item.title}</strong><small>{exercises.length ? exercises.map((id) => exerciseLabels[id] ?? id).join(" · ") : item.status === "in_progress" ? "In progress" : "No analyzer sessions recorded"}</small></div><div className="progress-history-stats"><strong>{reps}<small>DETECTED REPS</small></strong><strong>{durationLabel(duration)}<small>SESSION TIME</small></strong><strong>{interruptions}<small>INTERRUPTIONS</small></strong></div></div>
              {!!measured.length && <details className="progress-measured"><summary>Measured joint angles · {measured.length} reading{measured.length === 1 ? "" : "s"}</summary><p>{measured.slice(0, 8).join(" · ")}</p></details>}
              {allowedToRate && <div className="progress-difficulty"><div><strong>How difficult did this workout feel?</strong><small>Self-reported · helps the Coach make cautious suggestions.</small></div><div role="group" aria-label={`Difficulty for ${item.title}`}>{DIFFICULTY_LEVELS.map((level) => <button type="button" key={level} aria-pressed={rating === level} className={rating === level ? "is-selected" : ""} onClick={() => reportDifficulty(item, level)}>{difficultyLabels[level]}</button>)}</div></div>}
            </article>;
          })}</div> : <div className="progress-empty"><span>✳</span><div><strong>Nothing logged yet.</strong><p>Completed Live Training sessions will be listed here. Nothing is estimated or filled in.</p></div><Link href="/">Start free training ↗</Link></div>}
        </section>
      </>}
      <footer className="progress-footer"><span>FORMGUARD · DATA SAVED ON THIS DEVICE</span><div><Link href="/coach">ASK THE COACH ↗</Link><Link href="/plan">VIEW WORKOUT PLAN ↗</Link></div></footer>
    </div>
  </main>;
}
