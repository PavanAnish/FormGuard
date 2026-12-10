"use client";

import { useState } from "react";
import { savePlanAfterUserApproval } from "@/lib/aiApproval";
import type { FitnessProfile } from "@/lib/fitnessProfile";
import { EXERCISES } from "@/lib/workoutPlan";
import type { AgentPlanProposal } from "@/lib/aiAgent";
import "./workoutPlanApproval.css";

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export function WorkoutPlanApproval({
  proposal, profile, onAccept, onModify, onCancel,
}: {
  proposal: AgentPlanProposal;
  profile: FitnessProfile;
  onAccept: () => void;
  onModify: () => void;
  onCancel: () => void;
}) {
  const [message, setMessage] = useState("");
  const [saved, setSaved] = useState(false);

  const accept = () => {
    if (saved) return;
    if (proposal.replacesExistingPlan && !window.confirm("Accepting this plan will replace your current weekly workout plan. Continue?")) return;
    let storage: Storage;
    try { storage = window.localStorage; }
    catch { setMessage("Browser storage is unavailable. This plan could not be saved."); return; }
    const result = savePlanAfterUserApproval(proposal.recommendation, profile, true, storage);
    if (!result.saved) {
      setMessage(result.reason === "storage_error" ? "This plan could not be saved. Check your browser storage settings." : "This plan did not pass validation. Ask the Coach for a new preview.");
      return;
    }
    setSaved(true);
    setMessage("Plan approved and saved on this device.");
    onAccept();
  };

  return (
    <section className="ai-plan-approval" aria-labelledby="ai-plan-title">
      <header className="ai-plan-approval-header">
        <div><p className="ai-plan-eyebrow"><span /> REVIEW BEFORE SAVING</p><h2 id="ai-plan-title">{proposal.recommendation.title}</h2><p>{proposal.recommendation.summary}</p></div>
        <span className="ai-plan-review-tag">{proposal.recommendation.fitnessGoal.replaceAll("_", " ")} · {proposal.recommendation.planDurationWeeks}-WEEK PLAN</span>
      </header>
      <div className="ai-plan-days">
        {proposal.recommendation.days.map((day) => <article className="ai-plan-day" key={`${day.weekday}-${day.title}`}>
          <h3><span>{String(day.weekday + 1).padStart(2, "0")}</span>{WEEKDAYS[day.weekday] ?? "Workout day"} · {day.title}</h3>
          <ul>
            {day.exercises.map((exercise, index) => {
              const info = EXERCISES[exercise.exerciseId];
              return <li key={`${exercise.exerciseId}-${index}`}>
                <div className="ai-plan-exercise-title"><strong>{info?.name ?? "Unrecognized movement"}</strong><span>{info ? "FORMGUARD TRACKING AVAILABLE" : "TRACKING UNAVAILABLE"}</span></div>
                <p>{info?.instructions ?? "This movement could not be verified against the exercise registry."}</p>
                <div className="ai-plan-exercise-meta"><span>{exercise.sets} SETS</span><span>{exercise.targetReps} TARGET REPS</span><span>{exercise.durationMinutes} MIN</span><span>{exercise.restSeconds} SEC REST</span><span>{info?.orientation ?? "Orientation unavailable"}</span></div>
                <small>{exercise.rationale}</small>
              </li>;
            })}
          </ul>
        </article>)}
      </div>
      <p className="ai-plan-approval-note">This is a proposed plan. Target repetitions are goals, not completed repetitions. Nothing is saved until you approve it.</p>
      {message && <p role="status" className={`ai-plan-save-message${saved ? " is-saved" : ""}`}>{message}</p>}
      <div className="ai-plan-approval-actions">
        <button type="button" className="ai-plan-cancel" onClick={onCancel} disabled={saved}>Cancel</button>
        <button type="button" className="ai-plan-modify" onClick={onModify} disabled={saved}>Modify plan</button>
        <button type="button" className="ai-plan-accept" onClick={accept} disabled={saved}>Accept plan <span aria-hidden="true">→</span></button>
      </div>
    </section>
  );
}
