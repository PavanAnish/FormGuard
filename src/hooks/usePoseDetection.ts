"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import type { NormalizedLandmark, PoseLandmarker as PoseLandmarkerType } from "@mediapipe/tasks-vision";

type PoseStatus = "idle" | "initializing" | "searching" | "detected" | "error";
type PoseState = { status: PoseStatus; message?: string };
export type PoseFrameHandler = (
  landmarks: readonly (NormalizedLandmark | undefined)[] | undefined,
  timestampMs: number,
  videoWidth: number,
  videoHeight: number,
) => void;

const WASM_URL = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/wasm";
const MODEL_URL = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";

let sharedLandmarker: Promise<PoseLandmarkerType> | null = null;
let activeConsumers = 0;
let poseConnections: Array<{ start: number; end: number }> = [];

async function acquireLandmarker(): Promise<PoseLandmarkerType> {
  if (typeof window === "undefined") throw new Error("AI vision is only available in the browser.");
  if (!sharedLandmarker) {
    sharedLandmarker = (async () => {
      const { FilesetResolver, PoseLandmarker } = await import("@mediapipe/tasks-vision");
      poseConnections = PoseLandmarker.POSE_CONNECTIONS;
      const vision = await FilesetResolver.forVisionTasks(WASM_URL);
      const options = {
        runningMode: "VIDEO",
        numPoses: 1,
        minPoseDetectionConfidence: 0.5,
        minPosePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      } as const;
      try {
        return await PoseLandmarker.createFromOptions(vision, {
          ...options,
          baseOptions: { modelAssetPath: MODEL_URL, delegate: "GPU" },
        });
      } catch (gpuError) {
        console.warn("MediaPipe GPU delegate unavailable; retrying with CPU", gpuError);
        return PoseLandmarker.createFromOptions(vision, {
          ...options,
          baseOptions: { modelAssetPath: MODEL_URL, delegate: "CPU" },
        });
      }
    })().catch((error: unknown) => {
      sharedLandmarker = null;
      throw error;
    });
  }
  const pending = sharedLandmarker;
  activeConsumers += 1;
  try {
    return await pending;
  } catch (error) {
    activeConsumers = Math.max(0, activeConsumers - 1);
    throw error;
  }
}

function releaseLandmarker(): void {
  activeConsumers = Math.max(0, activeConsumers - 1);
  const current = sharedLandmarker;
  if (!current || activeConsumers !== 0) return;
  void current.then((landmarker) => {
    if (activeConsumers === 0 && sharedLandmarker === current) {
      landmarker.close();
      sharedLandmarker = null;
    }
  }).catch(() => {
    if (activeConsumers === 0 && sharedLandmarker === current) sharedLandmarker = null;
  });
}

export function usePoseDetection(
  videoRef: RefObject<HTMLVideoElement | null>,
  enabled: boolean,
  canvasRef: RefObject<HTMLCanvasElement | null>,
  onPoseFrame?: PoseFrameHandler,
): PoseState {
  const [state, setState] = useState<PoseState>({ status: "idle" });
  const stateRef = useRef(state);
  stateRef.current = state;
  const onPoseFrameRef = useRef(onPoseFrame);
  onPoseFrameRef.current = onPoseFrame;

  useEffect(() => {
    if (!enabled) {
      setState({ status: "idle" });
      return;
    }

    let disposed = false;
    let frameId = 0;
    let landmarker: PoseLandmarkerType | null = null;
    let lastVideoTime = -1;
    let lastTimestamp = 0;
    const context = canvasRef.current?.getContext("2d");
    setState({ status: "initializing" });

    const draw = (landmarks: NormalizedLandmark[] | undefined, width: number, height: number) => {
      const canvas = canvasRef.current;
      const ctx = context;
      if (!canvas || !ctx) return;
      const dpr = window.devicePixelRatio || 1;
      const pixelWidth = Math.max(1, Math.round(width * dpr));
      const pixelHeight = Math.max(1, Math.round(height * dpr));
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      if (!landmarks?.length) return;

      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.lineWidth = Math.max(2, width / 210);
      ctx.strokeStyle = "rgba(162, 255, 99, 0.92)";
      ctx.shadowColor = "rgba(162, 255, 99, 0.42)";
      ctx.shadowBlur = 10;
      for (const { start, end } of poseConnections) {
        const a = landmarks[start];
        const b = landmarks[end];
        if (!a || !b || (a.visibility ?? 1) < 0.3 || (b.visibility ?? 1) < 0.3) continue;
        ctx.beginPath();
        ctx.moveTo(a.x * width, a.y * height);
        ctx.lineTo(b.x * width, b.y * height);
        ctx.stroke();
      }
      ctx.shadowBlur = 7;
      for (const point of landmarks) {
        if ((point.visibility ?? 1) < 0.3) continue;
        ctx.beginPath();
        ctx.arc(point.x * width, point.y * height, Math.max(2.4, width / 150), 0, Math.PI * 2);
        ctx.fillStyle = "#d8ffb2";
        ctx.fill();
        ctx.strokeStyle = "#79ec45";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.shadowBlur = 0;
    };

    const run = async () => {
      try {
        landmarker = await acquireLandmarker();
        if (disposed) {
          releaseLandmarker();
          landmarker = null;
          return;
        }
        setState({ status: "searching" });
        const tick = () => {
          if (disposed) return;
          const video = videoRef.current;
          const canvas = canvasRef.current;
          if (!landmarker || !video || !canvas) return;
          if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth > 0 && video.currentTime !== lastVideoTime) {
            lastVideoTime = video.currentTime;
            const timestamp = Math.max(performance.now(), lastTimestamp + 0.01);
            lastTimestamp = timestamp;
            try {
              const result = landmarker.detectForVideo(video, timestamp);
              const landmarks = result.landmarks[0];
              onPoseFrameRef.current?.(landmarks, timestamp, video.videoWidth, video.videoHeight);
              draw(landmarks, video.clientWidth, video.clientHeight);
              const nextStatus: PoseStatus = landmarks?.some((point) => (point.visibility ?? 1) >= 0.3) ? "detected" : "searching";
              if (stateRef.current.status !== nextStatus) {
                stateRef.current = { status: nextStatus };
                setState(stateRef.current);
              }
            } catch (error) {
              console.error("Pose detection frame failed", error);
              setState({ status: "error", message: "AI vision paused. Try stopping and restarting the camera." });
              disposed = true;
              releaseLandmarker();
              landmarker = null;
              context?.clearRect(0, 0, canvas.width, canvas.height);
              return;
            }
          }
          frameId = window.requestAnimationFrame(tick);
        };
        frameId = window.requestAnimationFrame(tick);
      } catch (error) {
        if (!disposed) {
          console.error("Pose landmarker failed to initialize", error);
          setState({ status: "error", message: "AI vision couldn’t initialize. Check your connection and restart the camera." });
        }
      }
    };

    void run();
    return () => {
      disposed = true;
      window.cancelAnimationFrame(frameId);
      if (landmarker) releaseLandmarker();
      if (context && canvasRef.current) context.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
    };
  }, [enabled, videoRef, canvasRef]);

  return state;
}

