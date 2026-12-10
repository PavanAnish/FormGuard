"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePoseDetection, type PoseFrameHandler } from "@/hooks/usePoseDetection";
import { useSquatAnalysis } from "@/hooks/useSquatAnalysis";
import { useHandRaiseAnalysis } from "@/hooks/useHandRaiseAnalysis";
import { useCoachingEngine } from "@/hooks/useCoachingEngine";
import { useVoiceFeedback } from "@/hooks/useVoiceFeedback";

type CameraState = "idle" | "loading" | "active" | "error";
type ExerciseMode = "squat" | "handraise";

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
  const [cameraState, setCameraState] = useState<CameraState>("idle");
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [exerciseMode, setExerciseMode] = useState<ExerciseMode>("squat");
  const [voiceFeedbackEnabled, setVoiceFeedbackEnabled] = useState(false);
  const squat = useSquatAnalysis(cameraState === "active" && exerciseMode === "squat");
  const handRaise = useHandRaiseAnalysis(cameraState === "active" && exerciseMode === "handraise");
  const coaching = useCoachingEngine(exerciseMode, cameraState === "active");
  useVoiceFeedback(voiceFeedbackEnabled, coaching.snapshot.feedback);
  const onPoseFrame = useCallback<PoseFrameHandler>((landmarks, timestampMs, videoWidth, videoHeight) => {
    if (exerciseMode === "handraise") {
      const analysis = handRaise.onPoseFrame(landmarks);
      coaching.onHandRaiseAnalysis(analysis);
    } else {
      const analysis = squat.onPoseFrame(landmarks, timestampMs, videoWidth, videoHeight);
      coaching.onSquatAnalysis(analysis);
    }
  }, [exerciseMode, handRaise.onPoseFrame, squat.onPoseFrame, coaching.onHandRaiseAnalysis, coaching.onSquatAnalysis]);
  const pose = usePoseDetection(videoRef, cameraState === "active", canvasRef, onPoseFrame);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraState("idle");
    setCameraError(null);
  }, []);

  const startCamera = useCallback(async () => {
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(cameraErrorMessage(null));
      setCameraState("error");
      return;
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
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) {
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        setCameraState("idle");
        return;
      }
      video.srcObject = stream;
      await video.play();
      setCameraState("active");
    } catch (error) {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setCameraError(cameraErrorMessage(error));
      setCameraState("error");
    }
  }, []);

  useEffect(() => () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  const isCameraActive = cameraState === "active";
  const visionMessage = pose.status === "initializing"
    ? "Initializing AI vision..."
    : pose.status === "detected"
      ? "Person detected"
      : pose.status === "error"
        ? pose.message ?? "AI vision couldn’t start"
        : "Move into camera view";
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

        <div className="exercise-selector" role="group" aria-label="Exercise testing mode">
          <span className="exercise-selector-label">ANALYSIS MODE</span>
          <button type="button" className={`mode-button ${exerciseMode === "squat" ? "mode-button-active" : ""}`} aria-pressed={exerciseMode === "squat"} onClick={() => setExerciseMode("squat")}>Squat Mode</button>
          <button type="button" className={`mode-button ${exerciseMode === "handraise" ? "mode-button-active" : ""}`} aria-pressed={exerciseMode === "handraise"} onClick={() => setExerciseMode("handraise")}>HandRaise Test Mode <span className="temporary-tag">TEMP</span></button>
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
              {isCameraActive && <div className="camera-overlay-bottom"><span className={`detection-indicator ${pose.status === "detected" ? "detection-indicator-on" : ""}`} />{visionMessage}</div>}
            </div>

            {cameraError && <p className="error-message" role="alert">{cameraError}</p>}
            {pose.status === "error" && isCameraActive && <p className="error-message" role="alert">{pose.message}</p>}

            <div className="camera-controls">
              <div className="camera-hint"><span className="hint-icon">⌖</span><span>Frame your full body for the best experience.</span></div>
              {isCameraActive ? (
                <button className="button button-stop" onClick={stopCamera}><span className="stop-square" />Stop camera</button>
              ) : (
                <button className="button button-start" onClick={startCamera} disabled={cameraState === "loading"}>
                  {cameraState === "loading" ? <span className="spinner" /> : <span className="button-camera-icon">◉</span>}
                  {cameraState === "loading" ? "Connecting..." : "Start camera"}
                  {cameraState !== "loading" && <span className="button-arrow">↗</span>}
                </button>
              )}
            </div>
          </section>

          <aside className="side-column">
            {exerciseMode === "squat" ? (
              <section className="side-card metrics-card" aria-label="Live squat analysis">
                <div className="side-card-heading"><span className="card-index">01</span><span>LIVE SQUAT ANALYSIS</span><span className="heading-rule" /></div>
                <div className="metrics-count-row">
                  <div className="rep-count"><strong>{squat.analysis.reps}</strong><span>REPS</span></div>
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
                <div className="metrics-footer"><span>ENGINEERING THRESHOLDS · NOT FORM GRADING</span><button type="button" onClick={squat.reset}>Reset</button></div>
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
                <div className="metrics-footer"><span>ONE RAISE + LOWER CYCLE = ONE REP</span><button type="button" onClick={handRaise.reset}>Reset</button></div>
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
              <div className="side-card-heading"><span className="card-index">03</span><span>QUICK SETUP</span><span className="heading-rule" /></div>
              <ol className="setup-list">
                <li><span className="setup-number">1</span><span>Place your device at hip height</span></li>
                <li><span className="setup-number">2</span><span>Step back until your full body is in frame</span></li>
                <li><span className="setup-number">3</span><span>Find a spot with even lighting</span></li>
              </ol>
            </section>

          <div className="privacy-card"><span className="privacy-lock" aria-hidden="true">⌑</span><p><strong>Your privacy matters.</strong><br/>Video stays on this device and is never recorded.</p><span className="privacy-check">✓</span></div>
          </aside>
        </div>

        <footer className="page-footer"><span>FORMGUARD <span className="footer-separator">/</span> MOVE WELL, FEEL GOOD.</span><span>BUILT FOR YOUR EVERYDAY BEST <span className="footer-heart">♥</span></span></footer>
      </section>
    </main>
  );
}
