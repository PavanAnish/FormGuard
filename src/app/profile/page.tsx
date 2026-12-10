"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import {
  emptyFitnessProfile,
  FITNESS_PROFILE_KEY,
  isFitnessProfile,
  isFitnessProfileComplete,
  parseFitnessProfile,
  type FitnessEquipment,
  type FitnessExperience,
  type FitnessGoal,
  type FitnessProfile,
} from "@/lib/fitnessProfile";
import "./profile.css";

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export default function FitnessProfilePage() {
  const [profile, setProfile] = useState<FitnessProfile>(() => emptyFitnessProfile());
  const [loaded, setLoaded] = useState(false);
  const [notice, setNotice] = useState("");
  const [saved, setSaved] = useState(true);
  const complete = isFitnessProfileComplete(profile);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(FITNESS_PROFILE_KEY);
      setProfile(parseFitnessProfile(raw));
      setSaved(raw ? isFitnessProfile(JSON.parse(raw)) : false);
    } catch {
      setNotice("Browser storage is unavailable. Profile changes may not persist after this page closes.");
    }
    setLoaded(true);
  }, []);

  const update = (patch: Partial<FitnessProfile>) => {
    setProfile((current) => ({ ...current, ...patch }));
    setSaved(false);
    setNotice("");
  };

  const toggleEquipment = (equipment: FitnessEquipment) => {
    const selected = profile.equipment;
    const next = selected.includes(equipment)
      ? selected.filter((item) => item !== equipment)
      : equipment === "no_equipment"
        ? [equipment]
        : [...selected.filter((item) => item !== "no_equipment"), equipment];
    update({ equipment: next });
  };

  const toggleDay = (weekday: number) => {
    const next = profile.preferredDays.includes(weekday)
      ? profile.preferredDays.filter((day) => day !== weekday)
      : [...profile.preferredDays, weekday].sort((a, b) => a - b);
    update({ preferredDays: next });
  };

  const saveProfile = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    try {
      window.localStorage.setItem(FITNESS_PROFILE_KEY, JSON.stringify(profile));
      setSaved(true);
      setNotice("Your profile is saved on this device.");
    } catch {
      setSaved(false);
      setNotice("Could not save your profile. Check your browser storage settings.");
    }
  };

  return (
    <main className="profile-page">
      <header className="profile-topbar">
        <Link className="profile-brand" href="/plan"><span className="profile-brand-mark"><i /></span>FORMGUARD<span className="profile-brand-light"> / PROFILE</span></Link>
        <nav aria-label="FormGuard sections" className="profile-nav">
          <Link href="/coach">AI Coach</Link>
          <Link href="/plan">Workout Plan</Link>
          <Link href="/progress">Progress</Link>
          <Link href="/profile" aria-current="page">Profile</Link>
          <Link href="/">Live Training <span aria-hidden="true">↗</span></Link>
        </nav>
      </header>

      <div className="profile-wrap">
        <section className="profile-intro">
          <div>
            <p className="profile-eyebrow"><span /> YOUR STARTING POINT</p>
            <h1>{complete ? <>Fitness <em>Profile</em></> : <>Make it <em>yours.</em></>}</h1>
            <p className="profile-lede">A few preferences help shape a plan that fits your week. You can update these any time.</p>
          </div>
          <div className={`profile-completion${complete ? " is-complete" : ""}`}><span className="profile-completion-dot" />{complete ? "PROFILE READY" : "PROFILE IN PROGRESS"}</div>
        </section>

        {notice && <div className="profile-notice" role="status">{notice}<button type="button" onClick={() => setNotice("")} aria-label="Dismiss message">×</button></div>}

        <form className="profile-form" onSubmit={saveProfile}>
          <section className="profile-section">
            <div className="profile-section-heading"><span>01</span><div><h2>Where are you starting?</h2><p>Choose the experience level that feels right for you.</p></div></div>
            <div className="profile-options profile-experience-options">
              {([
                ["beginner", "Beginner", "Building a routine or returning to movement."],
                ["intermediate", "Intermediate", "Comfortable with regular workouts."],
                ["advanced", "Advanced", "Experienced and familiar with training."],
              ] as const).map(([value, label, description]) => <label className={`profile-choice-card${profile.experience === value ? " is-selected" : ""}`} key={value}>
                <input type="radio" name="experience" value={value} checked={profile.experience === value} onChange={() => update({ experience: value as FitnessExperience })} />
                <span className="profile-choice-mark" /><span><strong>{label}</strong><small>{description}</small></span>
              </label>)}
            </div>
          </section>

          <section className="profile-section">
            <div className="profile-section-heading"><span>02</span><div><h2>What would you like to focus on?</h2><p>Your goal guides the kind of workout plan we create.</p></div></div>
            <div className="profile-options profile-goal-options">
              {([
                ["general_fitness", "General fitness"], ["strength", "Strength"], ["endurance", "Endurance"], ["consistency", "Consistency"],
              ] as const).map(([value, label]) => <label className={`profile-pill${profile.goal === value ? " is-selected" : ""}`} key={value}>
                <input type="radio" name="goal" value={value} checked={profile.goal === value} onChange={() => update({ goal: value as FitnessGoal })} />
                <span className="profile-pill-mark" />{label}
              </label>)}
            </div>
          </section>

          <section className="profile-section">
            <div className="profile-section-heading"><span>03</span><div><h2>What equipment can you use?</h2><p>Select all that are available to you. No equipment can be selected by itself.</p></div></div>
            <div className="profile-options profile-goal-options">
              {([
                ["no_equipment", "No equipment"], ["dumbbells", "Dumbbells"], ["resistance_bands", "Resistance bands"],
              ] as const).map(([value, label]) => <label className={`profile-pill${profile.equipment.includes(value) ? " is-selected" : ""}`} key={value}>
                <input type="checkbox" checked={profile.equipment.includes(value)} onChange={() => toggleEquipment(value as FitnessEquipment)} />
                <span className="profile-pill-mark" />{label}
              </label>)}
            </div>
          </section>

          <section className="profile-section profile-split-section">
            <div className="profile-section-heading"><span>04</span><div><h2>How much time do you have?</h2><p>Choose a comfortable session length.</p></div></div>
            <div className="profile-options profile-duration-options">
              {([10, 20, 30, 45] as const).map((minutes) => <label className={`profile-duration${profile.workoutMinutes === minutes ? " is-selected" : ""}`} key={minutes}>
                <input type="radio" name="duration" value={minutes} checked={profile.workoutMinutes === minutes} onChange={() => update({ workoutMinutes: minutes })} />
                <span>{minutes}</span><small>MIN</small>
              </label>)}
            </div>
          </section>

          <section className="profile-section">
            <div className="profile-section-heading"><span>05</span><div><h2>Which days work for you?</h2><p>Pick any days you’re usually available. Select at least one to personalize your plan.</p></div></div>
            <div className="profile-options profile-days-options">
              {WEEKDAYS.map((day, index) => <label className={`profile-day-choice${profile.preferredDays.includes(index) ? " is-selected" : ""}`} key={day}>
                <input type="checkbox" checked={profile.preferredDays.includes(index)} onChange={() => toggleDay(index)} />
                <span>{day.slice(0, 3)}</span>
              </label>)}
            </div>
          </section>

          <section className="profile-section profile-restrictions-section">
            <div className="profile-section-heading"><span>06</span><div><h2>Movements to leave out?</h2><p>Optional. List exercise names you prefer to avoid, one per line.</p></div></div>
            <label className="profile-restrictions-label" htmlFor="profile-restrictions">MOVEMENT PREFERENCES</label>
            <textarea id="profile-restrictions" rows={3} maxLength={1000} value={profile.restrictions.join("\n")} onChange={(event) => update({ restrictions: event.target.value.split("\n").map((line) => line.trim().slice(0, 80)).filter(Boolean).slice(0, 30) })} placeholder={"For example:\nSquats\nJumping jacks"} />
            <p className="profile-privacy-note">These are movement preferences, not medical information. FormGuard doesn’t infer health conditions.</p>
          </section>

          <div className="profile-save-row">
            <p>{complete ? "Your saved preferences can personalize your workout template." : "You can save an incomplete profile and keep using FormGuard."}</p>
            <button className="profile-save-button" type="submit" disabled={!loaded || saved}>{saved ? "Profile saved ✓" : "Save profile"}<span aria-hidden="true">→</span></button>
          </div>
        </form>

        <footer className="profile-footer"><span>FORMGUARD · BUILT AROUND YOUR ROUTINE</span><Link href="/plan">BACK TO WORKOUT PLAN ↗</Link></footer>
      </div>
    </main>
  );
}
