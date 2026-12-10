"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePoseDetection, type PoseFrameHandler } from "@/hooks/usePoseDetection";
import { useSquatAnalysis } from "@/hooks/useSquatAnalysis";
import { usePushUpAnalysis } from "@/hooks/usePushUpAnalysis";
import { useHandRaiseAnalysis } from "@/hooks/useHandRaiseAnalysis";
import { useCoachingEngine } from "@/hooks/useCoachingEngine";
import { useVoiceFeedback } from "@/hooks/useVoiceFeedback";
import { useWorkoutSession } from "@/hooks/useWorkoutSession";
import type { CompletedWorkoutSession } from "@/lib/workoutSessions";

type CameraState = "idle" | "loading" | "active" | "error";
type ExerciseMode = "squat" | "pushup" | "handraise";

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
  const session = useWorkoutSession();
  const squat = useSquatAnalysis();
  const pushUp = usePushUpAnalysis();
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
    } else {
      const analysis = squat.onPoseFrame(landmarks, timestampMs, videoWidth, videoHeight);
      const coached = coaching.onSquatAnalysis(analysis);
      session.observeSquat(analysis, coached.feedback);
    }
  }, [exerciseMode, session.workout.status, session.observeSquat, session.observePushUp, handRaise.onPoseFrame, squat.onPoseFrame, pushUp.onPoseFrame, coaching.onHandRaiseAnalysis, coaching.onSquatAnalysis]);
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
  }, [exerciseMode, handRaise.suspend, pushUp.suspend, releaseCamera, session.pause, squat.suspend]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      releaseCamera();
    };
  }, [releaseCamera]);

  const isCameraActive = cameraState === "active";
  const workoutStatus = session.workout.status;
  const isWorkoutActive = workoutStatus === "running" || workoutStatus === "paused";
  const displayRepetitions = isWorkoutActive ? session.workout.repetitions : exerciseMode === "squat" ? squat.analysis.reps : exerciseMode === "pushup" ? pushUp.analysis.reps : handRaise.analysis.reps;
  const displayMode = exerciseMode === "squat" ? "Squat" : exerciseMode === "pushup" ? "Push-up" : "HandRaise test";
  const formattedTime = `${String(Math.floor(session.workout.elapsedSeconds / 60)).padStart(2, "0")}:${String(session.workout.elapsedSeconds % 60).padStart(2, "0")}`;

  const startWorkout = useCallback(async () => {
    const cameraReady = isCameraActive || await startCamera();
    if (!cameraReady) return;
    squat.reset();
    pushUp.reset();
    handRaise.reset();
    coaching.reset();
    session.start(exerciseMode);
  }, [isCameraActive, startCamera, squat.reset, pushUp.reset, handRaise.reset, coaching.reset, session.start, exerciseMode]);

  const pauseWorkout = useCallback(() => {
    session.pause();
    if (exerciseMode === "squat") squat.suspend();
    else if (exerciseMode === "pushup") pushUp.suspend();
    else handRaise.suspend();
  }, [session.pause, exerciseMode, squat.suspend, pushUp.suspend, handRaise.suspend]);

  const resumeWorkout = useCallback(async () => {
    const cameraReady = isCameraActive || await startCamera();
    if (!cameraReady) return;
    if (exerciseMode === "squat") squat.suspend();
    else if (exerciseMode === "pushup") pushUp.suspend();
    session.resume();
  }, [isCameraActive, startCamera, exerciseMode, squat.suspend, pushUp.suspend, session.resume]);

  const endWorkout = useCallback(() => {
    setEndedSession(session.end());
    stopCamera();
  }, [session.end, stopCamera]);

  const resetWorkout = useCallback(() => {
    squat.reset();
    pushUp.reset();
    handRaise.reset();
    coaching.reset();
    session.reset(exerciseMode);
    if (!isCameraActive) session.pause();
    setEndedSession(undefined);
  }, [squat.reset, pushUp.reset, handRaise.reset, coaching.reset, session.reset, session.pause, exerciseMode, isCameraActive]);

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
      <header className="topbar">
        <a className="brand" href="#" aria-label="FormGuard home">
          <span className="brand-mark" aria-hidden="true"><span /></span>
          <span>form<span className="brand-light">guard</span></span>
        </a>
        <div className="topbar-right">
          <span className="privacy-note"><span className="privacy-dot" />Processed on your device</span>
        </div>
      </header>

      <section className="workspace" aria-labelledby="page-title">
        <div className="intro-row">
          <div>
            <p className="eyebrow"><span className="eyebrow-line" />YOUR PERSONAL FORM COACH</p>
            <h1 id="page-title">Move with <span>confidence.</span></h1>
            <p className="intro-copy">Set up your space. FormGuard will keep an eye on your movement.</p>
          </div>
          <div className="session-chip"><span className="session-chip-icon">✳</span> FREE TRAINING SESSION</div>
        </div>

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
              <li><strong>3</strong><span><b>Choose a mode</b>Select Squat or the temporary HandRaise test, then start your session.</span></li>
            </ol>
            <button type="button" className="text-button welcome-dismiss" onClick={() => setShowWelcome(false)}>Continue to dashboard <span aria-hidden="true">→</span></button>
          </section>
        )}

        <div className="exercise-selector" role="group" aria-label="Exercise testing mode">
          <span className="exercise-selector-label">ANALYSIS MODE</span>
          <button type="button" disabled={isWorkoutActive} className={`mode-button ${exerciseMode === "squat" ? "mode-button-active" : ""}`} aria-pressed={exerciseMode === "squat"} onClick={() => setExerciseMode("squat")}>Squat Mode</button>
          <button type="button" disabled={isWorkoutActive} className={`mode-button ${exerciseMode === "handraise" ? "mode-button-active" : ""}`} aria-pressed={exerciseMode === "handraise"} onClick={() => setExerciseMode("handraise")}>HandRaise Test Mode <span className="temporary-tag">TEMP</span></button>
          <span className="selected-mode">SELECTED · {displayMode.toUpperCase()}</span>
        </div>

        <div className="training-layout">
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
              <p className="coach-message" aria-live="polite">{coaching.snapshot.feedback.message}</p>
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

            <section className="side-card guide-card">
              <div className="side-card-heading"><span className="card-index">04</span><span>QUICK SETUP</span><span className="heading-rule" /></div>
              <ol className="setup-list">
                <li><span className="setup-number">1</span><span>Place your device at hip height</span></li>
                <li><span className="setup-number">2</span><span>Step back until your full body is in frame</span></li>
                <li><span className="setup-number">3</span><span>Find a spot with even lighting</span></li>
              </ol>
            </section>

          <div className="privacy-card"><span className="privacy-lock" aria-hidden="true">⌑</span><p><strong>Your privacy matters.</strong><br/>Video stays on this device and is never recorded.</p><span className="privacy-check">✓</span></div>
          </aside>
        </div>

        {workoutStatus === "ended" && session.workout.mode === exerciseMode && (
          <section className="analytics-section summary-section" aria-label="Workout session summary">
            <div className="analytics-heading"><div><p className="eyebrow"><span className="eyebrow-line" />SESSION COMPLETE</p><h2>Good work. <span>Here’s your session.</span></h2></div><button className="text-button" onClick={() => setEndedSession(undefined)}>Dismiss</button></div>
            {session.workout.mode === "handraise" ? (
              <p className="insufficient-note">HandRaise test mode is for movement testing; it is excluded from squat analytics and saved squat history.</p>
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
          </section>
        )}

        <div className="analytics-layout">
          <section className="analytics-section" aria-label="Workout analytics">
            <div className="analytics-heading"><div><p className="eyebrow"><span className="eyebrow-line" />MEASURED WORKOUT DATA</p><h2>Session <span>analytics.</span></h2></div><span className="analytics-caption">LOCAL TO THIS DEVICE</span></div>
            {exerciseMode === "squat" && (isWorkoutActive || workoutStatus === "ended") ? <AngleChart angles={session.workout.bottomAngles} /> : <p className="insufficient-note">Complete a squat workout to chart measured bottom knee angles.</p>}
            <p className="analytics-footnote">Charts use bottom knee angles recorded by the squat analyzer for completed repetitions. No estimates are added.</p>
          </section>
          <section className="analytics-section history-section" aria-label="Previous squat sessions">
            <div className="analytics-heading"><div><p className="eyebrow"><span className="eyebrow-line" />ON THIS DEVICE</p><h2>Previous <span>sessions.</span></h2></div><span className="history-count">{session.history.length} SAVED</span></div>
            {session.history.length ? <ul className="history-list">{session.history.map((item) => <li key={item.id}>
              <div className="history-date"><strong>{new Date(item.date).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}</strong><span>{new Date(item.date).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}</span></div>
              <div className="history-numbers"><strong>{item.repetitions} <small>REPS</small></strong><strong>{Math.floor(item.durationSeconds / 60)}:{String(item.durationSeconds % 60).padStart(2, "0")} <small>TIME</small></strong><strong>{item.averageBottomAngle === null ? "—" : `${item.averageBottomAngle.toFixed(1)}°`} <small>AVG. ANGLE</small></strong></div>
              <button className="text-button" aria-label={`Delete session from ${new Date(item.date).toLocaleDateString()}`} onClick={() => session.deleteHistory(item.id)}>Delete</button>
            </li>)}</ul> : <p className="insufficient-note">Completed squat sessions saved on this device will appear here.</p>}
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
