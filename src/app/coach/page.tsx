"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { WorkoutPlanApproval } from "@/components/WorkoutPlanApproval";
import { emptyFitnessProfile, FITNESS_PROFILE_KEY, parseFitnessProfile, type FitnessProfile } from "@/lib/fitnessProfile";
import type { AgentMessage, AgentPlanProposal } from "@/lib/aiAgent";
import { localDateKey, parseWorkoutPlan, WORKOUT_PLAN_KEY, createDefaultWorkoutPlan, type WorkoutPlan } from "@/lib/workoutPlan";
import { parseCompletedWorkoutSessions, WORKOUT_SESSIONS_KEY, type CompletedWorkoutSession } from "@/lib/workoutSessions";
import "./coach.css";

type ChatMessage = AgentMessage & { id: string; tools?: string[] };
const STARTERS = ["How am I doing this week?", "Help me build a plan for my schedule.", "Show me how to do a squat safely."];

export default function CoachPage() {
  const [profile, setProfile] = useState<FitnessProfile>(() => emptyFitnessProfile());
  const [history, setHistory] = useState<CompletedWorkoutSession[]>([]);
  const [plan, setPlan] = useState<WorkoutPlan>(() => createDefaultWorkoutPlan());
  const [messages, setMessages] = useState<ChatMessage[]>([{ id: "welcome", role: "assistant", text: "Hey, I’m your FormGuard Coach. Ask about your training, your saved progress, or a movement. I can also create a plan preview for you to review." }]);
  const [proposal, setProposal] = useState<AgentPlanProposal | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    try {
      setProfile(parseFitnessProfile(window.localStorage.getItem(FITNESS_PROFILE_KEY)));
      setHistory(parseCompletedWorkoutSessions(window.localStorage.getItem(WORKOUT_SESSIONS_KEY)));
      setPlan(parseWorkoutPlan(window.localStorage.getItem(WORKOUT_PLAN_KEY)));
    } catch {
      setNotice("Browser storage is unavailable. The Coach can still answer general questions.");
    }
  }, []);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [messages, busy, proposal]);

  const send = async (event?: FormEvent, prompt?: string) => {
    event?.preventDefault();
    const message = (prompt ?? draft).trim();
    if (!message || busy) return;
    const userMessage: ChatMessage = { id: crypto.randomUUID(), role: "user", text: message };
    const prior = messages.filter((item) => item.id !== "welcome").slice(-12).map(({ role, text }) => ({ role, text }));
    setMessages((current) => [...current, userMessage]);
    setDraft("");
    setNotice("");
    setBusy(true);
    setProposal(null);
    try {
      const response = await fetch("/api/ai/agent", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, conversation: prior, context: { profile, history, currentPlan: plan, today: localDateKey(new Date()) } }),
      });
      const result = await response.json() as { reply?: string; toolsUsed?: string[]; proposal?: AgentPlanProposal; error?: { message?: string } };
      if (!response.ok) throw new Error(result.error?.message || "The Coach could not respond. Please try again.");
      setMessages((current) => [...current, { id: crypto.randomUUID(), role: "assistant", text: result.reply || "I’m here. What would you like help with?", tools: result.toolsUsed }]);
      if (result.proposal?.requiresApproval) setProposal(result.proposal);
    } catch (error) {
      const messageText = error instanceof Error ? error.message : "The Coach is temporarily unavailable.";
      setNotice(messageText);
      setMessages((current) => [...current, { id: crypto.randomUUID(), role: "assistant", text: "I couldn’t reach the Coach just now. You can try again in a moment." }]);
    } finally { setBusy(false); }
  };

  const planAccepted = () => {
    try { setPlan(parseWorkoutPlan(window.localStorage.getItem(WORKOUT_PLAN_KEY))); }
    catch { /* The approval component already reports storage errors. */ }
    setProposal(null);
    setMessages((current) => [...current, { id: crypto.randomUUID(), role: "assistant", text: "Your plan is approved and saved on this device. You can review or adjust the week any time." }]);
  };

  return <main className="coach-page">
    <header className="coach-topbar">
      <Link className="coach-brand" href="/plan"><span className="coach-brand-mark"><i /></span>FORMGUARD<span className="coach-brand-light"> / COACH</span></Link>
      <nav aria-label="FormGuard sections" className="coach-nav">
        <Link href="/coach" aria-current="page">AI Coach</Link><Link href="/plan">Workout Plan</Link><Link href="/profile">Profile</Link><Link href="/">Live Training <span aria-hidden="true">↗</span></Link>
      </nav>
    </header>
    <div className="coach-shell">
      <aside className="coach-aside">
        <p className="coach-eyebrow"><span /> PERSONAL TRAINING, IN YOUR CORNER</p>
        <h1>Progress starts<br />with a <em>conversation.</em></h1>
        <p className="coach-intro-copy">A steady, practical coach for your at-home routine. Ask about your saved workouts, learn a movement, or shape a plan that fits.</p>
        <div className="coach-status"><span className="coach-status-dot" /><div><strong>YOUR DEVICE, YOUR DATA</strong><small>Uses your saved profile and workout sessions when you ask.</small></div></div>
        <div className="coach-shortcuts"><p>QUICK START</p>{STARTERS.map((starter, index) => <button key={starter} type="button" onClick={() => void send(undefined, starter)} disabled={busy}><span>0{index + 1}</span>{starter}<b>↗</b></button>)}</div>
        <Link className="coach-profile-link" href="/profile">Update your preferences <span>↗</span></Link>
      </aside>

      <section className="coach-chat" aria-label="AI Coach conversation">
        <header className="coach-chat-head"><div className="coach-avatar" aria-hidden="true"><i /><i /><i /></div><div><strong>FORMGUARD COACH</strong><span><i /> READY WHEN YOU ARE</span></div><button type="button" onClick={() => { setMessages([{ id: "welcome", role: "assistant", text: "Hey, I’m your FormGuard Coach. Ask about your training, your saved progress, or a movement. I can also create a plan preview for you to review." }]); setProposal(null); setNotice(""); }} disabled={busy}>NEW CHAT ↻</button></header>
        <div className="coach-thread" aria-live="polite" aria-relevant="additions text">
          <div className="coach-date-marker">YOUR COACHING SPACE · PRIVATE TO THIS SESSION</div>
          {messages.map((message) => <article className={`coach-message ${message.role === "user" ? "is-user" : "is-assistant"}`} key={message.id}>
            {message.role === "assistant" && <span className="coach-message-icon" aria-hidden="true">F</span>}
            <div className="coach-bubble"><p>{message.text}</p>{message.tools?.length ? <small>USED YOUR SAVED {message.tools.map((tool) => tool.replace(/[A-Z]/g, (letter) => ` ${letter}`).toUpperCase()).join(" · ")}</small> : null}</div>
          </article>)}
          {busy && <div className="coach-typing" role="status"><span /><span /><span /> Coach is thinking</div>}
          {proposal && <WorkoutPlanApproval proposal={proposal} profile={profile} onAccept={planAccepted} onModify={() => { setDraft("Please revise this plan. "); setProposal(null); requestAnimationFrame(() => inputRef.current?.focus()); }} onCancel={() => setProposal(null)} />}
          <div ref={endRef} />
        </div>
        {notice && <div className="coach-notice" role="status">{notice}<button type="button" onClick={() => setNotice("")}>Dismiss</button></div>}
        <form className="coach-composer" onSubmit={(event) => void send(event)}>
          <label htmlFor="coach-input">MESSAGE YOUR COACH</label>
          <div><textarea ref={inputRef} id="coach-input" rows={2} maxLength={1000} value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Ask about your training or request a plan preview…" disabled={busy} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void send(); } }} /><button type="submit" disabled={busy || !draft.trim()} aria-label="Send message">SEND <span>→</span></button></div>
          <p>General fitness guidance only. Pause if movement causes pain; the Coach can’t diagnose injuries or health conditions.</p>
        </form>
      </section>
    </div>
    <footer className="coach-footer"><span>FORMGUARD · TRAIN AT YOUR PACE</span><Link href="/plan">VIEW YOUR WEEKLY PLAN ↗</Link></footer>
  </main>;
}
