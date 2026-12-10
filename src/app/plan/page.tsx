"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createPersonalizedWorkoutPlan, FITNESS_PROFILE_KEY, isFitnessProfileComplete, parseFitnessProfile, type FitnessProfile } from "@/lib/fitnessProfile";
import {
  createDefaultWorkoutPlan,
  dateForWeekday,
  EXERCISES,
  localDateKey,
  movePlanDay,
  parseWorkoutPlan,
  WORKOUT_PLAN_KEY,
  type PlanDay,
  type PlanExercise,
  type TrackedExerciseId,
  type WorkoutPlan,
} from "@/lib/workoutPlan";
import "./plan.css";

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const EXERCISE_IDS = Object.keys(EXERCISES) as TrackedExerciseId[];

function makeId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function newExercise(exerciseId: TrackedExerciseId, index: number): PlanExercise {
  return { id: `${exerciseId}-${index}-${makeId()}`, exerciseId, sets: 3, targetReps: 10, durationMinutes: EXERCISES[exerciseId].durationMinutes, restSeconds: 60, skipped: false };
}

function duration(day: PlanDay) {
  return day.exercises.filter((exercise) => !exercise.skipped).reduce((sum, exercise) => sum + exercise.durationMinutes + Math.ceil(exercise.sets * exercise.restSeconds / 60), 0);
}

function PlanExerciseEditor({
  exercise, index, total, onChange, onReplace, onRemove, onMove, onSkip,
}: {
  exercise: PlanExercise; index: number; total: number;
  onChange: (patch: Partial<PlanExercise>) => void;
  onReplace: (id: TrackedExerciseId) => void; onRemove: () => void;
  onMove: (delta: number) => void; onSkip: () => void;
}) {
  const info = EXERCISES[exercise.exerciseId];
  return (
    <article className={`plan-exercise${exercise.skipped ? " is-skipped" : ""}`}>
      <div className="plan-exercise-top">
        <span className="plan-exercise-number">{String(index + 1).padStart(2, "0")}</span>
        <div className="plan-exercise-name">
          <strong>{info.name}</strong>
          <span>{info.orientation} · TRACKING AVAILABLE</span>
        </div>
        <div className="plan-order-controls" aria-label={`Reorder ${info.name}`}>
          <button type="button" onClick={() => onMove(-1)} disabled={index === 0} aria-label="Move exercise up">↑</button>
          <button type="button" onClick={() => onMove(1)} disabled={index === total - 1} aria-label="Move exercise down">↓</button>
        </div>
      </div>
      <p className="plan-instructions">{info.instructions}</p>
      <div className="plan-exercise-fields">
        <label>Replace
          <select value={exercise.exerciseId} onChange={(event) => onReplace(event.target.value as TrackedExerciseId)}>
            {EXERCISE_IDS.map((id) => <option value={id} key={id}>{EXERCISES[id].name}</option>)}
          </select>
        </label>
        <label>Sets
          <input type="number" min={1} max={20} value={exercise.sets} onChange={(event) => onChange({ sets: Math.min(20, Math.max(1, Number(event.target.value) || 1)) })} />
        </label>
        <label>Target reps
          <input type="number" min={1} max={500} value={exercise.targetReps} onChange={(event) => onChange({ targetReps: Math.min(500, Math.max(1, Number(event.target.value) || 1)) })} />
        </label>
        <label>Duration · min
          <input type="number" min={1} max={180} value={exercise.durationMinutes} onChange={(event) => onChange({ durationMinutes: Math.min(180, Math.max(1, Number(event.target.value) || 1)) })} />
        </label>
        <label>Rest · sec
          <input type="number" min={0} max={600} step={15} value={exercise.restSeconds} onChange={(event) => onChange({ restSeconds: Math.min(600, Math.max(0, Number(event.target.value) || 0)) })} />
        </label>
      </div>
      <div className="plan-exercise-bottom">
        <span className="plan-exercise-note">Target reps are a goal. Live Training records detected reps separately.</span>
        <div>
          <button type="button" className="plan-text-button" onClick={onSkip}>{exercise.skipped ? "Include" : "Skip"}</button>
          <button type="button" className="plan-text-button plan-remove-button" onClick={onRemove}>Remove</button>
        </div>
      </div>
    </article>
  );
}

export default function WorkoutPlanPage() {
  const [plan, setPlan] = useState<WorkoutPlan>(() => createDefaultWorkoutPlan());
  const [loaded, setLoaded] = useState(false);
  const [expanded, setExpanded] = useState<number | null>(0);
  const [notice, setNotice] = useState("");
  const [reschedule, setReschedule] = useState<number | null>(null);
  const [fitnessProfile, setFitnessProfile] = useState<FitnessProfile>(() => ({ version: 1, experience: "", goal: "", equipment: [], workoutMinutes: 20, preferredDays: [], restrictions: [] }));
  // Keep server markup deterministic; switch to the user's local date after hydration.
  const [currentDate, setCurrentDate] = useState<Date>(() => new Date(2000, 0, 3));

  useEffect(() => {
    try {
      setPlan(parseWorkoutPlan(window.localStorage.getItem(WORKOUT_PLAN_KEY)));
      setFitnessProfile(parseFitnessProfile(window.localStorage.getItem(FITNESS_PROFILE_KEY)));
    } catch {
      setPlan(createDefaultWorkoutPlan());
      setNotice("Browser storage is unavailable. Changes may not persist after this page closes.");
    }
    setCurrentDate(new Date());
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try {
      window.localStorage.setItem(WORKOUT_PLAN_KEY, JSON.stringify(plan));
    } catch {
      setNotice("Could not save this plan. Check your browser storage settings.");
    }
  }, [loaded, plan]);

  const today = localDateKey(currentDate);
  const todayWorkout = useMemo(() => {
    const weekday = (currentDate.getDay() + 6) % 7;
    return plan.days[weekday];
  }, [currentDate, plan.days]);
  const workoutDays = plan.days.filter((day) => !day.restDay);
  const completedCount = workoutDays.filter((day) => plan.completedOn.includes(localDateKey(dateForWeekday(day.weekday, currentDate)))).length;
  const plannedCount = workoutDays.length;
  const weeklyMinutes = workoutDays.reduce((sum, day) => sum + duration(day), 0);
  const profileComplete = isFitnessProfileComplete(fitnessProfile);

  const personalizePlan = () => {
    if (!profileComplete) return;
    if (!window.confirm("Replace this week’s plan with an editable version shaped by your saved profile?")) return;
    setPlan({ ...createPersonalizedWorkoutPlan(fitnessProfile), completedOn: plan.completedOn });
    setNotice("Your plan was updated using your profile preferences. Review and edit it before training.");
    setExpanded(0);
  };

  const updateDay = useCallback((weekday: number, update: (day: PlanDay) => PlanDay) => {
    setPlan((current) => ({ ...current, days: current.days.map((day) => day.weekday === weekday ? update(day) : day) }));
  }, []);

  const updateExercise = (weekday: number, id: string, patch: Partial<PlanExercise>) => updateDay(weekday, (day) => ({
    ...day, exercises: day.exercises.map((exercise) => exercise.id === id ? { ...exercise, ...patch } : exercise),
  }));

  const addExercise = (weekday: number, exerciseId: TrackedExerciseId) => updateDay(weekday, (day) => ({
    ...day, restDay: false, title: day.restDay ? "Custom Workout" : day.title, category: day.restDay ? "PERSONAL TRAINING" : day.category,
    exercises: [...day.exercises, newExercise(exerciseId, day.exercises.length)],
  }));

  const replaceExercise = (weekday: number, id: string, exerciseId: TrackedExerciseId) => updateExercise(weekday, id, {
    exerciseId, durationMinutes: EXERCISES[exerciseId].durationMinutes,
  });

  const removeExercise = (weekday: number, id: string) => {
    const day = plan.days[weekday]!;
    if (day.exercises.length === 1 && !window.confirm("Removing the last exercise will make this a rest day. Continue?")) return;
    updateDay(weekday, (current) => {
      const exercises = current.exercises.filter((exercise) => exercise.id !== id);
      return { ...current, exercises, restDay: exercises.length === 0, ...(exercises.length === 0 ? { title: "Recovery", category: "REST DAY" } : {}) };
    });
  };

  const moveExercise = (weekday: number, index: number, delta: number) => updateDay(weekday, (day) => {
    const exercises = [...day.exercises];
    const destination = index + delta;
    [exercises[index], exercises[destination]] = [exercises[destination]!, exercises[index]!];
    return { ...day, exercises };
  });

  const toggleRest = (day: PlanDay) => {
    if (!day.restDay && !window.confirm(`Make ${WEEKDAYS[day.weekday]} a rest day and remove its ${day.exercises.length} exercises?`)) return;
    updateDay(day.weekday, (current) => current.restDay
      ? { ...current, restDay: false, title: "Custom Workout", category: "PERSONAL TRAINING", exercises: [newExercise("squat", 0)] }
      : { ...current, title: "Recovery", category: "REST DAY", restDay: true, exercises: [] });
  };

  const toggleComplete = (day: PlanDay) => {
    const date = localDateKey(dateForWeekday(day.weekday, currentDate));
    setPlan((current) => ({ ...current, completedOn: current.completedOn.includes(date)
      ? current.completedOn.filter((entry) => entry !== date)
      : [...current.completedOn, date].slice(-120) }));
  };

  const moveDay = (from: number, to: number) => {
    if (!plan.days[from] || !plan.days[to] || plan.days[from]!.restDay) return;
    const destination = plan.days[to]!;
    const message = destination.restDay
      ? `Move ${WEEKDAYS[from]} workout to ${WEEKDAYS[to]} and make ${WEEKDAYS[from]} a rest day?`
      : `Swap the ${WEEKDAYS[from]} and ${WEEKDAYS[to]} workouts?`;
    if (!window.confirm(message)) return;
    setPlan((current) => movePlanDay(current, from, to));
    setReschedule(null);
  };

  const renameDay = (weekday: number, title: string) => updateDay(weekday, (day) => ({ ...day, title }));

  return (
    <main className="plan-page">
      <header className="plan-topbar">
        <Link className="plan-brand" href="/"><span className="plan-brand-mark"><i /></span>FORMGUARD<span className="plan-brand-light"> / PLAN</span></Link>
        <nav aria-label="FormGuard sections" className="plan-nav">
          <Link href="/coach">AI Coach</Link>
          <Link href="/plan" aria-current="page">Workout Plan</Link>
          <Link href="/progress">Progress</Link>
          <Link href="/profile">Profile</Link>
          <Link href="/">Live Training <span aria-hidden="true">↗</span></Link>
        </nav>
      </header>
      <div className="plan-wrap">
        <section className="plan-intro">
          <div>
            <p className="plan-eyebrow"><span /> YOUR WEEK, YOUR PACE</p>
            <h1>Workout <em>Plan</em></h1>
            <p className="plan-lede">A flexible five-day starter split. Make it yours, one session at a time.</p>
          </div>
          <div className="plan-week-tag"><span className="plan-week-dot" /> WEEK OF {mondayLabel(currentDate)}</div>
        </section>

        {notice && <div role="status" className="plan-notice">{notice}<button type="button" onClick={() => setNotice("")} aria-label="Dismiss notice">×</button></div>}

        <section className="plan-overview" aria-label="This week's plan summary">
          <div className="plan-overview-title"><span className="plan-overview-icon">✳</span><div><strong>YOUR WEEK AT A GLANCE</strong><span>PLANNED FROM YOUR EDITABLE SCHEDULE</span></div></div>
          <div className="plan-stat"><strong>{completedCount}<i>/{plannedCount}</i></strong><span>WORKOUTS DONE</span></div>
          <div className="plan-stat"><strong>{plannedCount - completedCount}</strong><span>UP NEXT</span></div>
          <div className="plan-stat"><strong>{weeklyMinutes}<i> MIN</i></strong><span>ESTIMATED WEEKLY TIME</span></div>
          <div className="plan-consistency"><div><span>WEEKLY CONSISTENCY</span><strong>{plannedCount ? Math.round(completedCount / plannedCount * 100) : 0}%</strong></div><div className="plan-progress-track"><span style={{ width: `${plannedCount ? Math.round(completedCount / plannedCount * 100) : 0}%` }} /></div></div>
        </section>

        <section className="plan-profile-action">
          <div><span className="plan-profile-badge">✳</span><div><strong>{profileComplete ? "YOUR PROFILE IS READY" : "MAKE YOUR PLAN FIT YOUR WEEK"}</strong><p>{profileComplete ? `${fitnessProfile.experience} · ${fitnessProfile.workoutMinutes} min · ${fitnessProfile.preferredDays.length} preferred days` : "Add your preferences to shape your weekly schedule and session targets."}</p></div></div>
          <div>{profileComplete && <button type="button" onClick={personalizePlan}>Apply preferences <span aria-hidden="true">↻</span></button>}<Link href="/profile">{profileComplete ? "Edit profile ↗" : "Set up profile ↗"}</Link></div>
        </section>

        <div className="plan-section-head">
          <div><p className="plan-eyebrow"><span /> EDITABLE WEEKLY TEMPLATE</p><h2>Seven days. <em>Room to recover.</em></h2></div>
          <p>All listed movements use an available FormGuard tracker. Adjust goals to suit your day.</p>
        </div>

        <div className="plan-days">
          {plan.days.map((day) => {
            const date = dateForWeekday(day.weekday, currentDate);
            const dateKey = localDateKey(date);
            const complete = plan.completedOn.includes(dateKey);
            const isToday = dateKey === today;
            const isOpen = expanded === day.weekday;
            const est = duration(day);
            return (
              <section className={`plan-day${isOpen ? " plan-day-open" : ""}${day.restDay ? " plan-day-rest" : ""}${complete ? " plan-day-complete" : ""}`} key={day.weekday}>
                <button type="button" className="plan-day-summary" aria-expanded={isOpen} onClick={() => setExpanded(isOpen ? null : day.weekday)}>
                  <span className="plan-day-index">{String(day.weekday + 1).padStart(2, "0")}</span>
                  <span className="plan-day-date"><strong>{WEEKDAYS[day.weekday]}</strong><small>{date.toLocaleDateString(undefined, { month: "short", day: "numeric" })}{isToday ? " · TODAY" : ""}</small></span>
                  <span className="plan-day-main"><strong>{day.restDay ? "Recovery day" : day.title}</strong><small>{day.category}</small></span>
                  <span className="plan-day-meta">{day.restDay ? <><b className="plan-rest-tag">REST</b><small>Recharge and reset</small></> : <><b>{day.exercises.filter((exercise) => !exercise.skipped).length} EXERCISES</b><small>ABOUT {est} MIN</small></>}</span>
                  <span className={`plan-status${complete ? " plan-status-done" : ""}`}>{day.restDay ? "Recovery" : complete ? "Completed" : "Planned"}</span>
                  <span className="plan-chevron" aria-hidden="true">{isOpen ? "−" : "+"}</span>
                </button>
                {isOpen && <div className="plan-day-details">
                  <div className="plan-day-tools">
                    {day.restDay ? <span className="plan-rest-copy">A planned pause is part of a balanced week.</span> : <label className="plan-title-edit">Workout title<input value={day.title} maxLength={80} onChange={(event) => renameDay(day.weekday, event.target.value)} /></label>}
                    <div className="plan-day-actions">
                      {!day.restDay && <>
                        <Link className="plan-small-button plan-start-guided" href={`/guided?weekday=${day.weekday}`}>Start guided ↗</Link>
                        <button type="button" className="plan-small-button" onClick={() => toggleComplete(day)}>{complete ? "Undo completion" : "Mark complete"}</button>
                        <button type="button" className="plan-small-button" onClick={() => setReschedule(reschedule === day.weekday ? null : day.weekday)}>Reschedule</button>
                      </>}
                      <button type="button" className="plan-small-button" onClick={() => toggleRest(day)}>{day.restDay ? "Make workout day" : "Set as rest day"}</button>
                    </div>
                  </div>
                  {reschedule === day.weekday && !day.restDay && <div className="plan-reschedule">
                    <label>Move this session to
                      <select defaultValue="" onChange={(event) => event.target.value && moveDay(day.weekday, Number(event.target.value))}>
                        <option value="" disabled>Choose a day…</option>
                        {plan.days.filter((candidate) => candidate.weekday !== day.weekday).map((candidate) => <option key={candidate.weekday} value={candidate.weekday}>{WEEKDAYS[candidate.weekday]}{candidate.restDay ? " · rest day" : ` · ${candidate.title}`}</option>)}
                      </select>
                    </label>
                    <span>Moving to a rest day keeps the schedule at five training days. Existing workouts swap days.</span>
                    <button type="button" className="plan-text-button" onClick={() => setReschedule(null)}>Cancel</button>
                  </div>}
                  {!day.restDay && <div className="plan-exercise-list">
                    {day.exercises.map((exercise, index) => <PlanExerciseEditor key={exercise.id} exercise={exercise} index={index} total={day.exercises.length}
                      onChange={(patch) => updateExercise(day.weekday, exercise.id, patch)}
                      onReplace={(exerciseId) => replaceExercise(day.weekday, exercise.id, exerciseId)}
                      onRemove={() => removeExercise(day.weekday, exercise.id)}
                      onMove={(delta) => moveExercise(day.weekday, index, delta)}
                      onSkip={() => updateExercise(day.weekday, exercise.id, { skipped: !exercise.skipped })} />)}
                  </div>}
                  <div className="plan-add-row">
                    <label htmlFor={`add-exercise-${day.weekday}`}>Add a tracked exercise</label>
                    <select id={`add-exercise-${day.weekday}`} defaultValue="" onChange={(event) => {
                      if (event.target.value) addExercise(day.weekday, event.target.value as TrackedExerciseId);
                      event.target.value = "";
                    }}>
                      <option value="" disabled>Choose an exercise…</option>
                      {EXERCISE_IDS.map((id) => <option value={id} key={id}>{EXERCISES[id].name}</option>)}
                    </select>
                  </div>
                </div>}
              </section>
            );
          })}
        </div>

        <section className="plan-today">
          <div><p className="plan-eyebrow"><span /> {todayWorkout?.restDay ? "TODAY'S RECOVERY" : "READY WHEN YOU ARE"}</p><h2>{todayWorkout?.restDay ? "Take the space." : todayWorkout?.title}</h2><p>{todayWorkout?.restDay ? "A rest day is part of your plan. Return when it feels right." : `${todayWorkout?.exercises.filter((exercise) => !exercise.skipped).length} exercises · about ${duration(todayWorkout!)} minutes · ${todayWorkout?.category.toLowerCase()}`}</p></div>
          <div className="plan-today-actions"><button type="button" className="plan-outline-button" onClick={() => { setExpanded(todayWorkout?.weekday ?? 0); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Review workout</button>{!todayWorkout?.restDay && <><Link className="plan-primary-button" href={`/guided?weekday=${todayWorkout?.weekday ?? 0}`}>Start guided workout <span>→</span></Link><Link className="plan-outline-button" href="/">Start free training <span>↗</span></Link></>}</div>
        </section>

        <footer className="plan-footer"><span>FORMGUARD · TRAIN WITH INTENTION</span><span>YOUR PLAN IS SAVED ON THIS DEVICE</span></footer>
      </div>
    </main>
  );
}

function mondayLabel(date: Date) {
  return dateForWeekday(0, date).toLocaleDateString(undefined, { month: "short", day: "numeric" }).toUpperCase();
}
